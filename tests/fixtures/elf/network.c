/* zig cc -target x86_64-linux-gnu.2.34 -O2 -g -fno-sanitize=all -ffile-prefix-map=$PWD=/src -fPIC -shared network.c -o network.so */
#include <netdb.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

struct client { int fd; char name[16]; struct client *next; long bytes; };
struct client *clients;

int dial(const char *host, const char *port) {
  struct addrinfo hints, *list = 0, *it;
  int fd = -1;
  memset(&hints, 0, sizeof hints);
  hints.ai_socktype = SOCK_STREAM;
  if (getaddrinfo(host, port, &hints, &list) != 0) return -1;
  for (it = list; it; it = it->ai_next) {
    fd = socket(it->ai_family, it->ai_socktype, it->ai_protocol);
    if (fd < 0) continue;
    if (connect(fd, it->ai_addr, it->ai_addrlen) == 0) break;
    close(fd);
    fd = -1;
  }
  freeaddrinfo(list);
  return fd;
}

struct client *add(int fd, const char *name) {
  struct client *client = malloc(sizeof *client);
  client->fd = fd;
  strncpy(client->name, name, 15);
  client->next = clients;
  clients = client;
  return client;
}

/* The compiler puts `now` where `info` was. */
long age(const char *path) {
  long changed;
  { struct stat info; if (stat(path, &info)) return -1; changed = info.st_mtime; }
  { time_t now = time(0); return localtime(&now)->tm_year - changed; }
}

/* Arguments that do not go in the next general register. */
struct large { long parts[3]; };
struct pair { long first, second; };
struct mixed { double x; long y; };
struct large in_order(double scale, int a, struct large skipped, struct pair pair, float ratio, char *last) {
  return (struct large){{ (long)(scale * ratio) + a, skipped.parts[1] + pair.second, *last }};
}
long not_known(int a, struct mixed mixed, int b) { return a + mixed.y + b; }
int main(int argc, char **argv) { return dial(argv[1], argv[2]) + argc; }
