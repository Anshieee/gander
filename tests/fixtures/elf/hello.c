/* zig cc -target x86_64-linux-gnu.2.34 -O1 -Wl,--build-id=0x1234567890abcdef hello.c -o hello -s */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

extern void missing(void) __attribute__((weak));
__thread int per_thread = 7;

__attribute__((noinline)) static int count(const char *text) { return (int)strlen(text) + per_thread; }

int main(int argc, char **argv) {
  if (missing) missing();
  fprintf(stderr, "%d\n", count(argv[argc - 1]));
  return atoi(argv[0]);
}
