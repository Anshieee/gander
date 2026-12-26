/*
 * Functions with bugs that only a few inputs get to, for the fuzzer.
 * zig cc -target x86_64-linux-gnu -O1 -g -fno-unroll-loops -fno-builtin -fno-sanitize=all -ffile-prefix-map=$PWD=/src -nostdlib -shared fuzz.c -o fuzz.so
 */
typedef unsigned long size_t;
void *malloc(size_t size);
void free(void *memory);
int memcmp(const void *a, const void *b, size_t size);
int strcmp(const char *a, const char *b);
void exit(int code);
void abort(void);
int from_another_library(void);

static unsigned read_word(const unsigned char *at) { return at[0] | at[1] << 8 | at[2] << 16 | (unsigned)at[3] << 24; }

/* "IMG1", the number 0x1234abcd, and a count. It trusts the count. */
int read_image(const unsigned char *data, size_t size) {
  if (size < 12 || memcmp(data, "IMG1", 4) != 0) return -1;
  unsigned count = read_word(data + 8);
  if (read_word(data + 4) != 0x1234abcd) return -2;
  volatile int sum = 0; // or the loop reads many bytes at once
  for (unsigned i = 0; i < count && i < 100; i++) sum += data[12 + i];
  return sum;
}

int read_image_right(const unsigned char *data, size_t size) {
  if (size < 12 || memcmp(data, "IMG1", 4) != 0) return -1;
  unsigned count = read_word(data + 8);
  if (read_word(data + 4) != 0x1234abcd) return -2;
  volatile int sum = 0; // or the loop reads many bytes at once
  for (unsigned i = 0; i < count && i < size - 12; i++) sum += data[12 + i];
  return sum;
}

/* The size goes on the stack. */
int seventh(int a, int b, int c, int d, int e, const char *text, size_t size) { return size > 3 ? text[size] : a + b + c + d + e; }

int run_command(const char *name) {
  if (strcmp(name, "library") == 0) return from_another_library() + *(volatile int *)16;
  if (strcmp(name, "quit") == 0) exit(0);
  if (strcmp(name, "fail") == 0) abort();
  return name[0];
}

/* It writes over its own return address. */
int smash(const unsigned char *data, size_t size) {
  volatile unsigned char bytes[16];
  for (size_t i = 0; i < size; i++) bytes[i] = data[i];
  return bytes[3];
}

int stop_itself(const char *data, size_t size) {
  if (size > 2 && data[0] == 'A') __asm__("int3");
  return 0;
}

/* It reads pages that nobody wrote, and frees memory that nobody wrote. */
static volatile char zeros[4 * 4096];
int only_read(int at) {
  int sum = zeros[at];
  volatile char *made = malloc(5 * 4096);
  sum += made[2 * 4096];
  free((void *)made);
  return sum + zeros[at + 4096]; // another page
}
