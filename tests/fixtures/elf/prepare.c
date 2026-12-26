/*
 * What a function needs before it runs, and what stops it.
 * zig cc -target x86_64-linux-gnu.2.34 -O1 -g -fno-builtin -fno-sanitize=all -ffile-prefix-map=$PWD=/src -fPIC -shared prepare.c -o prepare.so
 */
#include <emmintrin.h>
#include <stdlib.h>
#include <string.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

extern int from_another_library(void);

static volatile int table[4], count, half_done; // or the compiler runs the constructors itself

__attribute__((constructor(101))) static void fill_table(void) { for (int i = 0; i < 4; i++) table[i] = 10 * i; count = 1; }
__attribute__((constructor(102))) static void needs_library(void) { half_done = 1; table[0] = from_another_library(); }
__attribute__((constructor(103))) static void add_one(void) { count++; }

int look_up(int i) { return table[i] + count + half_done; }

/* Reads 16 bytes at once at a multiple of 16, as a fast strlen does. */
int find_end(const char *text) {
  for (int i = 0;; i += 16) {
    int zeros = _mm_movemask_epi8(_mm_cmpeq_epi8(_mm_load_si128((const __m128i *)(text + i)), _mm_setzero_si128()));
    if (zeros) return i + __builtin_ctz(zeros);
  }
}
/* The same, but at any address. */
int letters_after(const char *text) { return _mm_movemask_epi8(_mm_loadu_si128((const __m128i *)(text + 9))); }

char before(const char *text) { return text[-1]; }
int year(void) { return 1970 + time(0) / 31556952; }
int thread(void) { return syscall(SYS_gettid); }
void use_all_memory(void) { for (;;) memset(malloc(1 << 20), 1, 1 << 20); }
void allocate_forever(void) { for (;;) free(malloc(16)); }
int resize(int size) {
  char *bytes = malloc(4);
  memcpy(bytes, "abc", 4);
  bytes = realloc(bytes, size);
  int last = bytes[size - 1];
  free(bytes + 1);
  return last;
}

struct inner { const char *text; const volatile int *numbers; };
struct outer { int index; struct inner *in; };
/* Reads through two structs. */
int inner_letter(const struct outer *outer) { return outer->in->text[outer->index]; }
