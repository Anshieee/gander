/* A program that changes its variables and crashes. */
#include <stdlib.h>
#include <string.h>

struct item { int id; const char *name; struct item *next; void *(*make)(size_t); double weight; };

static char name[32] = "in the file";
static struct item first = { 1, "constant", 0, 0, 0.5 };
static struct item *list = &first;
static const char *text = name;
static int counts[4] = { 1, 2, 3, 4 };
static char large[1 << 20];
static int grid[100][100];
static long untouched = 7;
static int *wrong;

__attribute__((noinline)) void crash(void) { *wrong = 5; }

int main(void) {
  struct item *item = malloc(sizeof *item);
  *item = (struct item){ 42, strdup("from malloc"), &first, malloc, 2.5 };
  first.next = item;
  first.make = malloc;
  first.id = -3;
  list = item;
  strcpy(name, "written while it ran");
  counts[2] = 0;
  counts[3] = 77;
  memset(large, 'x', sizeof large - 1);
  grid[99][98] = 5;
  wrong = (int *)0x18;
  crash();
  return (int)untouched;
}
