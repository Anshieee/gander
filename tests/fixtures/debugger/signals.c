/* A static program without libc. It has a function for SIGUSR1 and for its own int3, and ends in a way that no server can see. */
static long call(long number, long a, long b, long c, long d) {
  long result;
  register long fourth __asm__("r10") = d;
  __asm__ volatile("syscall" : "=a"(result) : "a"(number), "D"(a), "S"(b), "d"(c), "r"(fourth) : "rcx", "r11", "memory");
  return result;
}

static int hits;

static void on_user(int number) { (void)number; hits++; }

__attribute__((naked)) static void restore(void) { __asm__("mov $15, %eax\n syscall"); }

void _start(void) {
  struct { void (*handler)(int); unsigned long flags; void (*restorer)(void); unsigned long mask; } action = { on_user, 0x4000000, restore, 0 };
  long self = call(39, 0, 0, 0, 0);
  call(13, 10, (long)&action, 0, 8);
  call(13, 5, (long)&action, 0, 8);
  call(62, self, 10, 0, 0);
  __asm__("int3");
  call(1, 1, (long)"ready\n", 6, 0);
  call(62, self, 9, 0, 0);
}
