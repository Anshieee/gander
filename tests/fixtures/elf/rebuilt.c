// A program, and a version with small changes that was built again. Its functions have no names.
//   gcc -O2 -fPIC -shared -s -fcf-protection=none -fno-asynchronous-unwind-tables -o rebuilt-old.so rebuilt.c
//   gcc -O2 -fPIC -shared -s -fcf-protection=none -fno-asynchronous-unwind-tables -DNEW -o rebuilt-new.so rebuilt.c
#define HIDDEN __attribute__((noipa)) static

int printf(const char *, ...);
static int limits[4] = {3, 5, 7, 9};
#ifdef NEW
static int seen[40];
#endif
static int counters[8], total;

#ifdef NEW
HIDDEN int added(int x) { for (int i = 0; i < x; i++) seen[i % 40] ^= x * i + 77; return seen[3]; }
#endif

// The same in both.
HIDDEN int checksum(const unsigned char *p, int n) { int sum = 7; while (n-- > 0) sum = sum * 31 + *p++; return sum; }

// Two with the same code. Only one is used at a place that says which one it is.
HIDDEN int first_limit(int i) { __asm__(""); return limits[i & 3] + 1000; }
HIDDEN int other_limit(int i) { __asm__(""); return limits[i & 3] + 1000; }
int (*table[])(int) = {first_limit, other_limit};

// It gets a new check.
HIDDEN int parse(const unsigned char *p, int n) {
  if (n < 4) return -1;
  int kind = p[0] << 8 | p[1], length = p[2] << 8 | p[3];
#ifdef NEW
  if (length > 1024) return printf("too long: %d\n", length);
#endif
  if (length > n - 4) return -2;
  counters[kind & 7]++;
  for (int i = 0; i < length; i += 3) total += p[4 + i] ^ kind;
  return checksum(p + 4, length);
}

// It is gone, and one like it takes its place.
#ifndef NEW
HIDDEN int close_old(int *p) { for (int i = 0; i < 9; i++) p[i] = p[i + 1] * 3 + i; return printf("closed the old one %d\n", p[2]); }
#endif
HIDDEN int close_new(int *p) { for (int i = 0; i < 9; i++) p[i] = p[i + 1] * 3 + i;
#ifdef NEW
  p[0] = 1;
#endif
  return printf("closed the new one %d\n", p[2]); }

// The same in both, so it says which function is `parse` and which data is `total`.
HIDDEN int read_all(const unsigned char *p, int n) {
  int sum = 0;
  for (int i = 0; i < n; i += 64) { sum ^= parse(p + i, 64) * 5; total += sum; }
  return sum + first_limit(n) * 3 + printf("read %d bytes\n", n);
}

int start(const unsigned char *p, int n, int *q) {
  int result = read_all(p, n);
#ifdef NEW
  result += added(n);
#endif
  if (result > 100) result -= n * 9 + p[7];
  result ^= p[9] * 11 + n / 3;
#ifdef NEW
  result += close_new(q);
#else
  result += close_old(q);
#endif
  result ^= p[13] * 17 + n / 5;
#ifndef NEW
  result += close_new(q + 9);
#endif
  return result;
}
