// What a compiler leaves for the linker to do.
extern int other_file(const char *), other_variable;
extern __thread int other_thread;
int common_variable;             // -fcommon: the linker gives it a place
static int zeros[4], numbers[] = {1, 2, 3};
static __thread int own_thread = 7;
int first(int x) { return x + 1; }
static int second(int x) { return x * numbers[x & 1] + zeros[x & 3]; }
int (*const table[])(int) = {first, second, (int (*)(int))other_file};
int use(int x) {
  common_variable = other_variable + other_thread + own_thread;
  zeros[1] = x;
  switch (x) { case 0: return first(3); case 1: return other_file("one"); case 2: return table[x](4); case 3: return second(x); case 4: return x * 9; case 5: return other_file("five"); }
  return table[x & 1](x);
}
