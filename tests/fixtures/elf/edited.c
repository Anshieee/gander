// Two versions of a library where only small things changed, so nothing moves. It has no names, so nothing but the code says what is what.
//   mk() { clang --target=x86_64-linux-gnu -O1 -fPIC -fno-stack-protector -fno-asynchronous-unwind-tables -c $2 -o edited.o edited.c && ld.lld -shared -s -o $1 edited.o; rm edited.o; }
//   mk edited-old.so; mk edited-new.so -DNEW
void ext(int);
void say(const char *, const char *);
#ifdef NEW
#define PICK(before, after) after
#else
#define PICK(before, after) before
#endif
#define PUBLIC __attribute__((visibility("default")))
#define INSIDE static __attribute__((noinline))

// Two functions that are too short to be known by their code. `calls` uses the other one.
INSIDE void first(int a) { ext(a * 3); }
INSIDE void second(int a) { ext(a * 7); }
PUBLIC void users(int a) { first(a); second(a + 1); ext(a ^ 5); ext(a | 9); first(a - 4); second(a); }
PUBLIC int calls(int a) { ext(a + 30); ext(a * 5); PICK(first, second)(a); ext(a - 31); return a * 9; }

// The test changes its table of cases.
PUBLIC int cases(int n) {
  ext(n);
  switch (n) {
    case 0: users(11); ext(n * 2); break;
    case 1: ext(22); ext(n * 3); break;
    case 2: ext(33); ext(n + 9); ext(1); n = 7; break;
    case 3: say("three", "3"); n++; break;
    case 4: ext(55); users(n); ext(6); ext(n ^ 3); break;
  }
  return n * 3;
}

// A table with another function in its first place.
static int good(int a) { ext(a * 3); ext(a ^ 9); return a * 5 - 1; }
static int bad(int a) { ext(a * 7); if (a > 5) ext(a | 64); return a * 11 - 3; }
static int (*volatile const table[])(int) = {PICK(bad, good), good, bad};
PUBLIC int run(int n) { ext(n * 3); ext(n + 77); return table[n & 1](n) * 3; }

// A text that is too short to be one for `strings`.
PUBLIC void opens(const char *name) { ext(1); say(name, PICK("rb", "wb")); ext(2); ext(3); }

// The test changes which element it reads.
PUBLIC int reads(int a) {
  volatile int all[8];
  all[0] = a; all[4] = a * 2; all[5] = a * 3;
  ext(all[0]); ext(all[4]); ext(a + 5);
  return all[0];
}

// A block that goes to the end of the function, as compilers do with code that rarely runs.
#define BLOCK "1: imul edi, ebx, 13; call ext@PLT; lea edi, [rbx + 14]; call ext@PLT; mov edi, ebx; xor edi, 15; call ext@PLT; add ebx, 16;"
#define REST "2: mov edi, 17; call ext@PLT; lea edi, [rbx - 18]; call ext@PLT; imul eax, ebx, 19; pop rbx; ret;"
__asm__(".intel_syntax noprefix; .globl moves; .type moves, @function; moves: push rbx; mov ebx, edi; cmp edi, 6;" PICK("jl 2f;" BLOCK REST, "jge 1f;" REST BLOCK "jmp 2b;") ".size moves, . - moves; .att_syntax");
