/* Writes 20000 bytes, each number from 0 to 255 in its turn. Then it waits when it has an argument, and crashes when it has none. Without libc. */
static long call(long number, long a, long b, long c) {
  long result;
  __asm__ volatile("syscall" : "=a"(result) : "a"(number), "D"(a), "S"(b), "d"(c) : "rcx", "r11", "memory");
  return result;
}

static unsigned char bytes[20000];

__attribute__((used)) void run(long *stack) {
  for (int at = 0; at < 20000; at++) bytes[at] = at;
  for (long at = 0; at < 20000;) at += call(1, 1 + at % 2, (long)bytes + at, 777 < 20000 - at ? 777 : 20000 - at);
  if (stack[0] > 1) call(34, 0, 0, 0);
  *(volatile int *)8 = 1;
}

__asm__(".globl _start\n_start: mov %rsp, %rdi\n and $-16, %rsp\n call run\n");
