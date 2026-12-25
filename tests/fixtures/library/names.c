/* See library.c. */
int size_of_name(const char *name) { int size = 0; while (name[size] != 0) size++; return size; }
static int by_name(const char *a, const char *b) { while (*a && *a == *b) a++, b++; return *a - *b; }
static int by_size(const char *a, const char *b) { return size_of_name(a) - size_of_name(b); }
int (*const orders[])(const char *, const char *) = { by_name, by_size };
int compare_names(const char *a, const char *b, int order) { return orders[order & 1](a, b); }
