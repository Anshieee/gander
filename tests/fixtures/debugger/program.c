#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

struct box { char name[16]; int count; };

int handled;

static void on_signal(int number) { handled = number; }

__attribute__((noinline)) int twice(int n) { return n * 2; }

__attribute__((noinline)) int sum(int n) { return n == 0 ? 0 : n + sum(n - 1) * twice(1); }

static int compare(const void *a, const void *b) { return twice(*(const int *)a) - twice(*(const int *)b); }

__attribute__((noinline)) int fill(struct box *box, int count) { return box->count = count; }

int main(int argc, char **argv) {
  int values[] = {3, 1};
  puts("ready");
  fflush(stdout);
  if (argc == 1) return sum(2) + twice(1);
  switch (argv[1][0]) {
    case 'c': qsort(values, 2, sizeof *values, compare); break;
    case 'd': return sum(500);
    case 'n': return fill(0, 5);
    case 's': signal(SIGUSR1, on_signal); raise(SIGUSR1); break;
    case 'w': for (;;) usleep(1000);
  }
  return 3;
}
