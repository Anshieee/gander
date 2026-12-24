/* Functions on one line, for the end of the instructions that keep the arguments on the stack. */
__attribute__((noinline)) int add(int a, long b) { int c = a; a = 5; return c + b + a; }
__attribute__((noinline)) double scale(double by, float *to) { double more = by + 1; return more * *to; }
void _start(void) { float to = 2; add(1, 2); scale(3, &to); for (;;); }
