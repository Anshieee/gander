/*
 * Numbers with a fraction in the data, and texts with codes for the terminal.
 * zig cc -target x86_64-linux-gnu.2.31 -O1 -g0 -fno-sanitize=all -fno-pie -no-pie -s numbers.c -o numbers
 */
#include <stdio.h>
#include <string.h>
#define KEEP __attribute__((noinline))
KEEP static double scale(double a) { return a * 0.1 + 2147483647.0; }
KEEP static float scale_float(float a) { return a / 0.3f; }
/* Not a number with a fraction, although it goes through the same registers. */
struct pair { long a, b; };
KEEP static struct pair copy(void) { static const struct pair all = {0x4142434445464748, 7}; struct pair to; memcpy(&to, &all, sizeof to); return to; }
static double limit = 1.5;
KEEP static double changed(double a) { return a * limit; }
int main(int count, char **words) {
  if (count > 5) limit = count;
  struct pair both = copy();
  printf("\x1b[31m%s\x1b[0m %f %f %ld\n", words[0], scale(count) + changed(count), scale_float(count), both.a + both.b);
  puts("\x07\x02 no text");
  return 0;
}
