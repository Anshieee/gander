// A program that was built with other options, so most of its code is another one, and with one more variable of the thread. No function has a name.
//   gcc -Os -nostdlib -static -s -fcf-protection=none -fno-stack-protector -fno-asynchronous-unwind-tables -o options-old options.c
//   gcc -O3 -nostdlib -static -s -fcf-protection=none -fno-stack-protector -fno-asynchronous-unwind-tables -DNEW -o options-new options.c
#define HIDDEN __attribute__((noipa)) static

#ifdef NEW
static __thread volatile long before[3] = {1, 2, 3};
#endif
static __thread volatile int errors = 1, depth = 2;
static volatile int out;

// Only another variable of the thread moved in these two.
HIDDEN void fail(int code) { errors += code; }
HIDDEN void enter(void) { depth ^= 5; }

HIDDEN void say(const char *text) { while (*text) out = *text++; }

// The numbers and the text say which one it is.
HIDDEN unsigned hash(const char *p, int n) {
  unsigned sum = 0x1505;
  for (int i = 0; i < n; i++) sum = sum * 33 ^ p[i];
  return sum;
}
HIDDEN int header(const int *p, int n) {
  if (n < 24 || p[0] != 0x4b434150) { say("bad header"); fail(3); return -1; }
  int sum = 0;
  for (int i = 0; i < p[1]; i++) sum += p[i + 6] * 12;
  return sum;
}

// Nothing in these two says which one is which. Only the one that calls them does.
HIDDEN int low(const int *p, int n) { int sum = 0; for (int i = 0; i < n; i++) sum += p[i] * 700; return sum; }
HIDDEN int high(const int *p, int n) { int sum = 0; for (int i = 0; i < n; i++) sum -= p[i] * 700; return sum; }

HIDDEN int run(const char *p, int n) {
  enter();
  if (hash(p, n) == 0x7731) return header((const int *)p, n);
  say("not the right one");
  return low((const int *)p, n) + high((const int *)p, n);
}

void _start(void) {
#ifdef NEW
  before[1]++;
#endif
  out = run((const char *)&out, out);
  for (;;) ;
}
