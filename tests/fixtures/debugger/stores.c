/* A static program without libc, which writes to a variable three times. */
static volatile long counter;

void _start(void) {
  counter++;
  counter = 1; // the same number
  counter = 2;
  __asm__ volatile("syscall" :: "a"(60L), "D"(0L));
}
