// Two versions of functions that only a table has, so no call says which ones they are.
//   gcc:13 gcc -O1 -fPIC -shared -s -fcf-protection=none -fno-stack-protector -o slots-old.so slots.c, and -DNEW -o slots-new.so
void fill(char *, int);
int use(const char *, const char *, int);
int puts(const char *);

// The new version has one more local variable and one more call. The first array is larger, so the second one moves.
static int copy(int size) {
#ifdef NEW
  char first[80], second[32];
#else
  char first[64], second[32];
#endif
  int count = size * 3;
#ifdef NEW
  char extra[48];
  fill(extra, 48);
#endif
  fill(first, 64);
  fill(second, 32);
  count += use(first, second, size);
  if (count > 100) puts("too many");
  count ^= use(second, first, count * 5);
  if (count < -7) puts("too few");
  return count + first[3] * second[5];
}

// The same in both.
static int twice(int size) {
  int count = use("a", "b", size) * 2;
  if (count == 33) puts("33");
  return count - 4;
}

int (*table[])(int) = {copy, twice};
