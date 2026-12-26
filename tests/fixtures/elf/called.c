/*
 * Calls through a register or a place in memory, without debug information.
 * zig cc -target x86_64-linux-gnu.2.31 -O1 -g0 -fno-sanitize=all -fno-plt -fPIC -fvisibility=hidden -shared called.c -o called.so
 * zig cc -target x86_64-linux-gnu.2.31 -O0 -g0 -fno-sanitize=all -fno-pie -no-pie -DMAIN called.c -o called
 */
#include <stdlib.h>
#include <string.h>
#define EXPORT __attribute__((visibility("default"), noinline))
#define KEEP __attribute__((noinline))
KEEP static long add(long a) { return a + 1; }
KEEP static long take(long a) { return a - 1; }
KEEP static long twice(long a) { return a * 2; }
KEEP static long half(long a) { return a / 2; }

typedef long (*step)(long);
static const step steps[4] = {add, take, 0, twice};
struct command { const char *name; step run; };
static const struct command commands[3] = {{"half", half}, {"add", add}, {"take", take}};
/* The program can change these. */
static step hook = add;
step other_steps[2] = {take, half};
EXPORT void set(step to) { hook = to; other_steps[0] = to; }

EXPORT long table(long i, long a) { return steps[i & 3](a) + 1; }
/* The compiler can put an address before the table in the code. */
EXPORT long back(long a) { for (long i = 4; i > 0; i--) if (steps[i - 1]) a = steps[i - 1](a); return a; }
EXPORT long run(long i, long a) { return commands[i].run(a) + 1; }
EXPORT long find(const char *name, long a) {
  for (const struct command *at = commands; at != commands + 3; at++) if (!strcmp(at->name, name)) return at->run(a) + 1;
  return 0;
}
EXPORT long changes(long a) { return hook(a) + 1; }
EXPORT long changes_twice(long a) { step to = hook; return to(a) + to(a + 1); }
static int (*compare)(const char *, const char *) = strcmp;
EXPORT void set_compare(int (*to)(const char *, const char *)) { compare = to; }
EXPORT long imported(const char *a) { return compare(a, a) + 1; }
/* It starts with a function that never returns, and another one can return. */
static void (*fail)(void) = abort;
EXPORT void set_fail(void (*to)(void)) { fail = to; }
EXPORT long goes_on(long a) { fail(); return a * 7 + 1; }
EXPORT long changing(long i, long a) { return other_steps[i](a) + 1; }
/* The same register has one of two functions. */
EXPORT long either(long which, long a) { step to = which ? twice : half; __asm__("" : "+r"(to)); return to(a) + 1; }
EXPORT long choose(long which, long a) { step to; if (which) { to = twice; a++; } else { to = half; a--; } return to(a) + to(a + 1); }
/* The register keeps the address of the import for all the calls. */
EXPORT long same(const char *a) { return strcmp(a, "one") * 2 + strcmp(a, "two") * 3 + strcmp(a, "three") * 5 + strcmp(a, "four"); }
/* It counts from 1, so the code has the address of the place before the table. */
EXPORT long before(long i, long a) {
  const step *all = steps;
  __asm__ volatile("add $-8, %0; mov %2, %%rdi; call *(%0,%1,8)" : "+r"(all), "+r"(i), "+r"(a) : : "rax", "rcx", "rdx", "rsi", "rdi", "r8", "r9", "r10", "r11", "memory");
  return a;
}
/* Another function changes what it stored. */
EXPORT void find_step(long key, step *to) { if (key == 1) *to = twice; if (key == 2) *to = half; }
EXPORT long by_address(long key, long a) { step to = add; find_step(key, &to); return to(a) + to(a + 1); }
/* The code changes it without a plain store, as GCC does with `at++`. */
EXPORT long in_memory(long a) {
  const step *volatile at = steps;
  __asm__ volatile("addq $8, %0" : "+m"(at));
  return (*at)(a) + 1;
}
EXPORT long by_index(long i, long a) { step all[2] = {add, take}; all[i] = half; __asm__("" : "+m"(all)); return all[0](a) + all[1](a); }
/* Its index is 3 times something plus 1. */
static const step wide[9] = {add, take, half, half, twice, add, add, half, take};
EXPORT long column(long i, long a) { long at = 3 * i + 1; return wide[at](a) + at; }
/* The index can be negative. */
EXPORT long middle(signed char i, long a) { return (steps + 2)[i](a) + 1; }
/* The system calls `pick` to know what to write in the variable, and the program can change it. */
static volatile int which_step;
static step pick(void) { return which_step ? add : take; }
long picked(long a) __attribute__((ifunc("pick")));
static step picked_later = picked;
EXPORT void set_picked(step to) { picked_later = to; }
EXPORT long changes_picked(long a) { return picked_later(a) + 1; }
/* Nothing says it. */
EXPORT long given(step to, long a) { return to(a) + 1; }
#ifdef MAIN
int main(int count, char **words) { return (int)run(count, words[0][0]); }
#endif
