/*
 * The input and the function that uses it are only in tables.
 * zig cc -target x86_64-linux-gnu.2.31 -O1 -g0 -fno-sanitize=all -fno-pie -no-pie -s sources.c -o sources
 */
#include <sys/socket.h>
#include <unistd.h>
#define KEEP __attribute__((noinline))
static ssize_t from_file(int from, void *to, size_t size, int flags) { return read(from, to, size + flags); }
static ssize_t (*const readers[2])(int, void *, size_t, int) = {recv, from_file};
KEEP static int do_add(const char *text) { return text[1] + text[2]; }
KEEP static int do_quit(const char *text) { return -text[1]; }
static const struct { const char *name; int (*run)(const char *); } commands[2] = {{"add", do_add}, {"quit", do_quit}};
KEEP static int serve(int from, int kind) {
  char text[64];
  if (readers[kind & 1](from, text, sizeof text, 0) <= 0) return 0;
  return commands[text[0] & 1].run(text) + 1;
}
int main(int count, char **words) { return serve(0, words[0][0]); }
