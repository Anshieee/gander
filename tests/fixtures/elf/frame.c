/* zig cc -target x86_64-linux-gnu -O2 -g -fomit-frame-pointer -fno-sanitize=all -ffile-prefix-map=$PWD=/src -fPIC -shared -Wl,-z,undefs frame.c -o frame.so */
#include <netdb.h>

struct pair { long first; int second; };
extern void fill(struct pair *, char *);
extern int sink(int, int, int, int, int, int, short, long, const struct pair *);

int locals(int count, char *(*copy)(char *, const char *)) {
  char buffer[40];
  struct pair pair;
  fill(&pair, buffer);
  copy(buffer, "text");
  return sink(1, 2, 3, 4, 5, count, 7, pair.first, &pair);
}

/* The seventh argument and the next ones are on the stack. */
long many(int a, int b, int c, int d, int e, int f, long g, const struct pair *h) { return a + g + h->first; }

int name_of(const struct sockaddr *address, socklen_t size, char *host, int flags) {
  return getnameinfo(address, size, host, NI_MAXHOST, 0, 0, flags | NI_NUMERICHOST);
}
