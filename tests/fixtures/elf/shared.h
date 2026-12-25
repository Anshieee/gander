struct place { long x, y; const char *name; struct place *next; };
struct holder { struct place first, last; unsigned count; };
long measure(struct holder *);
