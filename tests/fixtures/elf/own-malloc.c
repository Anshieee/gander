/*
 * A static program with its own malloc, which cannot work before something starts libc.
 * zig cc -target x86_64-linux-musl -O1 -g -fno-builtin -fno-sanitize=all -ffile-prefix-map=$PWD=/src -nostdlib -static own-malloc.c -o own-malloc
 */
typedef unsigned long size_t;
static char *volatile arena;

__attribute__((noinline)) void *malloc(size_t size) { arena[0] = 1; return arena + size; }
__attribute__((noinline)) void free(void *memory) { arena[0] = (char)(size_t)memory; }

char *copy(const char *text) {
  size_t size = 1;
  while (text[size - 1]) size++;
  char *made = malloc(size);
  if (!made) return 0;
  for (size_t i = 0; i < size; i++) made[i] = text[i];
  return made;
}
int fill(int count) {
  volatile char *bytes = malloc(16);
  for (int i = 0; i < count; i++) bytes[i] = i;
  int last = bytes[count - 1];
  free((void *)bytes);
  return last;
}
int free_twice(void) { void *bytes = malloc(16); free(bytes); free(bytes); return 1; }

static volatile int starts; // or the compiler runs the constructor itself
__attribute__((constructor)) static void count_start(void) { starts++; }
int how_many_starts(void) { return starts; }

void _start(void) { copy("a"); fill(1); free_twice(); }
