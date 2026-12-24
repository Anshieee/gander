/* A program that crashes with variables in every kind of place. */
#include <stdlib.h>
#include <string.h>

struct point { int x, y; };
struct pair { long first; double second; };
struct item { const char *name; struct point at; int scores[300]; struct item *next; };

static int calls;

/* Its first argument is lost, because strlen gets another one. */
__attribute__((noipa)) int stop(long number, const char *text, int *where) {
  calls += (int)strlen(text);
  return *where;
}

/* With -O2 it ends with a jump to stop, which then returns to fail. */
__attribute__((noipa)) int relay(int *where, long number) { return stop(number + 1, "four", where); }

__attribute__((noinline)) static int fail(int *where, struct pair pair, double ratio, char letter) {
  static int count = 3;
  count += letter;
  calls = count;
  return relay(where, count) + (int)pair.first + (int)ratio;
}

__attribute__((noinline)) static int walk(struct item *item, int depth) {
  struct point here = { depth * 2, item->at.y };
  if (depth == 0) {
    struct pair pair = { item->scores[1], item->at.x / 2.0 };
    int depth = 99;
    return fail((int *)0x10, pair, pair.second * 3, 'q') + depth + here.x;
  }
  {
    long other = 5;
    calls += other;
  }
  int result = walk(item, depth - 1);
  return result * here.y + here.x + depth;
}

int main(int argc, char **argv) {
  struct item item = { .name = "the item", .at = { 7, -8 }, .next = 0 };
  const int constant = 42;
  char text[16] = "some text";
  for (int i = 0; i < 300; i++) item.scores[i] = i * argc;
  item.next = &item;
  int total = walk(&item, argc + 1);
  text[0] = (char)total;
  return (int)strlen(text) + constant + argv[0][0];
}
