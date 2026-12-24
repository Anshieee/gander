/* zig cc -target x86_64-linux-gnu -O1 -g -ffile-prefix-map=$PWD=/src -fPIC -shared types.c -o types.so */
enum level { LOW = -1, HIGH = 7 };
enum limit : unsigned long { NOTHING = 0, UNLIMITED = -1ul };

struct item {
  const char *name;
  struct item *next;
  union { int number; float ratio; } value;
  unsigned ready : 1, kind : 3;
  enum level level;
  enum limit limit;
  short sizes[2][3];
  int (*compare)(const struct item *, const void *, ...);
};
typedef struct item item_t;

struct hidden;
int total = 3;
extern int read_item(item_t *);

int count(item_t *first, struct hidden *unused, const int limit, ...) {
  static int calls = 5;
  item_t copy = *first;
  calls += total;
  return read_item(&copy) + limit + calls;
}
