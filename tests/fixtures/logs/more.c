#include <pthread.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#define APART __attribute__((noinline))
/* Crashes that crash.c does not have. */
APART int deep(int n) { volatile char room[4096]; room[0] = n; return deep(n + 1) + room[0]; }
APART void hit(int *at) { *at = 1; }
static void *wait_here(void *x) { for (;;) pause(); return x; }
static void *crash_here(void *x) { sleep(1); hit(x); return x; }
static void again(int signal) { hit((int *)16); }
APART void jump(void (*to)(void)) { to(); __asm__(""); }
int main(int count, char **arguments) {
  const char *how = count > 1 ? arguments[1] : "";
  pthread_t threads[4];
  if (!strcmp(how, "deep")) return deep(0);
  if (!strcmp(how, "threads")) { for (int i = 0; i < 3; i++) pthread_create(&threads[i], 0, wait_here, 0); pthread_create(&threads[3], 0, crash_here, 0); pthread_join(threads[3], 0); }
  if (!strcmp(how, "handler")) { signal(SIGSEGV, again); hit(0); }
  if (!strcmp(how, "jump")) jump((void (*)(void))0x1234);
  if (!strcmp(how, "trap")) __builtin_trap();
  if (!strcmp(how, "bus")) raise(SIGBUS);
  return 0;
}
