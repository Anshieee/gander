/* On Debian 12: gcc -O1 -g -rdynamic crash.c -o crash; gcc -O1 -g -fsanitize=address crash.c -o crash-asan */
#include <execinfo.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#define APART __attribute__((noinline))

/* The program crashes on purpose, in the way that its argument says. */
APART void put(volatile char *to, int at) { to[at] = 'x'; }
APART void fill(int size) { char *bytes = malloc(size); put(bytes, 0); put(bytes, size); free(bytes); }
APART void reuse(int size) { char *bytes = malloc(size); put(bytes, 0); free(bytes); put(bytes, 1); }
APART int divide(int a, int b) { return a / b; }
APART void copy(const char *from) { char *to = malloc(4); memcpy(to, from, strlen(from) + 1); puts(to); }
static void tell(int signal) {
  void *frames[32];
  backtrace_symbols_fd(frames, backtrace(frames, 32), 2);
  _exit(signal);
}
int main(int count, char **arguments) {
  const char *how = count > 1 ? arguments[1] : "";
  if (count > 2) signal(SIGSEGV, tell), signal(SIGABRT, tell);
  if (!strcmp(how, "null")) put(0, 8);
  if (!strcmp(how, "fill")) fill(8);
  if (!strcmp(how, "reuse")) reuse(8);
  if (!strcmp(how, "divide")) return divide(1, count - 2);
  if (!strcmp(how, "copy")) copy(how);
  if (!strcmp(how, "abort")) abort();
  return 0;
}
