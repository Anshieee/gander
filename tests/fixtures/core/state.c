// A library with debug information, whose variables have other values while the program runs.
#include <stdlib.h>

struct step { int id; const char *name; struct step *next; };

struct step first = { 1, "in the file", 0 };
struct step *last = &first;
static int counts[3] = { 5 };
void *owner;

int advance(struct step *from, int times) {
  struct step *made = malloc(sizeof *made);
  *made = (struct step){ from->id + times, "made", 0 };
  from->next = last = made;
  first.name = "in memory";
  counts[2] = times;
  int *nowhere = (int *)8;
  return *nowhere + made->id;
}
