/* sh build.sh */
struct item { int id; struct item *next; };
int walk(struct item *item, int (*visit)(struct item *));
void restore(void);

static long call(long number, long a, long b, long c, long d) {
  register long r10 __asm__("r10") = d;
  long result;
  __asm__ volatile("syscall" : "=a"(result) : "a"(number), "D"(a), "S"(b), "d"(c), "r"(r10) : "rcx", "r11", "memory");
  return result;
}
__attribute__((noinline)) int read_id(int *id) { volatile int copy = *id; return copy; }
__attribute__((noinline)) int visit(struct item *item) { return read_id(item->id == 2 ? (int *)0x10 : &item->id) + 1; }
void on_signal(int number) { read_id((int *)0x20); call(39, number, 0, 0, 0); }
int run(void) {
  struct item last = {2, 0}, first = {1, &last};
  struct { void (*handler)(int); long flags; void (*restore)(void); long mask; } action = {on_signal, 0x04000000, restore, 0};
  call(13, 11, (long)&action, 0, 8);
  return walk(&first, visit) + 1;
}
__asm__(".globl _start\n_start:\n.cfi_startproc\n.cfi_undefined rip\nand $-16, %rsp\ncall run\nud2\n.cfi_endproc\n");
