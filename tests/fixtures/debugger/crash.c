#include <signal.h>
#include <stdlib.h>

static void on_child(int number) { (void)number; }

__attribute__((noinline)) int factorial(int n) { return n < 2 ? 1 : n * factorial(n - 1); }

__attribute__((noinline)) void drop(char *volatile text) { free(text); free(text); }

int main(void) {
  signal(SIGCHLD, on_child);
  int result = factorial(3);
  raise(SIGCHLD);
  drop(malloc(8));
  return result;
}
