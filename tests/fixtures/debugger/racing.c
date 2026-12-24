/* A static program without libc, where two threads get to the same function at the same moment. */
#define THREADS 2
#define TIMES 4

static long call(long number, long a, long b, long c) {
  long result;
  __asm__ volatile("syscall" : "=a"(result) : "a"(number), "D"(a), "S"(b), "d"(c) : "rcx", "r11", "memory");
  return result;
}

static char stacks[THREADS][8192] __attribute__((aligned(16)));
static int waiting, done;

__attribute__((noinline)) int work(int number) {
  return number * 2;
}

__attribute__((used)) static void worker(void) {
  __atomic_add_fetch(&waiting, 1, __ATOMIC_SEQ_CST);
  while (__atomic_load_n(&waiting, __ATOMIC_SEQ_CST) < THREADS);
  for (int i = 1; i <= TIMES; i++) work(i);
  __atomic_add_fetch(&done, 1, __ATOMIC_SEQ_CST);
  call(60, 0, 0, 0);
}

/* The new thread has no return address on its stack, so it cannot return from a function. */
static void start(char *top) {
  register long none __asm__("r10") = 0;
  long result;
  __asm__ volatile("syscall\n test %%eax, %%eax\n jnz 1f\n xor %%ebp, %%ebp\n call worker\n1:" : "=a"(result) : "a"(56), "D"(0x50f00), "S"(top), "d"(0), "r"(none) : "rcx", "r11", "memory");
}

void _start(void) {
  for (int i = 0; i < THREADS; i++) start(stacks[i + 1]);
  while (__atomic_load_n(&done, __ATOMIC_SEQ_CST) < THREADS) call(24, 0, 0, 0);
  call(231, THREADS * TIMES, 0, 0);
}
