/* sh build.sh */
struct item { int id; struct item *next; };
int walk(struct item *item, int (*visit)(struct item *)) {
  volatile char room[64];
  int sum = 0;
  for (; item; item = item->next) { room[item->id] = 1; sum += visit(item) + room[0]; }
  return sum;
}

/* As the libc does it: the code where a handler returns, with where the kernel put the registers. */
__asm__(
  ".text\n.cfi_startproc\n.cfi_signal_frame\n"
  ".cfi_escape 0x0f, 0x04, 0x77, 0xa0, 0x01, 0x06\n" /* rsp */
  ".cfi_escape 0x10, 0x03, 0x03, 0x77, 0x80, 0x01\n" /* rbx */
  ".cfi_escape 0x10, 0x06, 0x03, 0x77, 0xf8, 0x00\n" /* rbp */
  ".cfi_escape 0x10, 0x10, 0x03, 0x77, 0xa8, 0x01\n" /* rip */
  "nop\n.globl restore\n.type restore, @function\nrestore:\nmov $15, %eax\nsyscall\n.cfi_endproc\n.size restore, .-restore\n");
