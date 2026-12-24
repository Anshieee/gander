/* zig cc -target x86_64-linux-gnu -O1 -g -ffile-prefix-map=$PWD=/src -fPIC -shared -fdata-sections -Wl,--gc-sections values.c -o values.so */
enum mode { READ = 1, WRITE = 2, ANY = -1 };

struct entry {
  int (*run)(int);
  const char *name;
  unsigned long size;
  enum mode mode;
  short pair[2];
  unsigned ready : 1, kind : 3;
  int bias : 4;
  union { int number; float ratio; } value;
};

static int twice(int value) { return value * 2; }
extern int missing(int);

struct entry table[16] = {
  [1] = { .run = twice, .name = "twice", .size = 0x28, .mode = WRITE, .value.ratio = 0.1f },
  [2] = { .run = missing, .name = "x", .mode = ANY, .pair = { 0, -7 }, .kind = 5, .bias = -3 },
  [13] = { .mode = 9, .pair = { 1, 2 }, .value.number = 3 },
};
struct entry *chosen = &table[13];
char words[] = "one\0two";
char codes[4] = { 'a', '\'', 1, -1 };
double half = 0.5;
_Bool enabled = 1;
int numbers[12] = { [4] = -5, 6, [9] = 7 };
struct { const char *start; unsigned long count; } sized[2] = { { "hello, world", 5 }, { "\x01", 1 } };
struct entry single = { .size = 7 };
long untouched[1000];
/* The linker removes this variable, but its debug information stays. */
__attribute__((visibility("hidden"))) int removed = 4;

int count(void) {
  static int calls = 5;
  return ++calls;
}
