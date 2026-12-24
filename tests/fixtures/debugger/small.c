/* A static program without libc. */
static long call(long number, long a, long b, long c) {
  long result;
  __asm__ volatile("syscall" : "=a"(result) : "a"(number), "D"(a), "S"(b), "d"(c) : "rcx", "r11", "memory");
  return result;
}

__attribute__((noinline)) int twice(int number) {
  return number * 2;
}

void _start(void) {
  int sum = twice(1);
  sum += twice(sum);
  call(1, 1, (long)"ready\n", 6);
  call(60, sum, 0, 0);
}
