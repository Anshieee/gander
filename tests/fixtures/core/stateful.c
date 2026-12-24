int advance(void *, int);
extern char first[];
extern void *owner;

int main(void) {
  int given = 40;
  owner = &main;
  return advance(first, given + 2);
}
