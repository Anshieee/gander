/* Talks with UDP. `server`: answers one message to the port 6969 from another port, as TFTP does, in a process of another user.
   `client`: asks the port 5353 two times. `nothing`: only waits. `both`: takes the first thing that comes to the port 5353
   with UDP or TCP of IPv6. `jail`: makes a process after it changes its root and its user. */
#include <arpa/inet.h>
#include <grp.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

static struct sockaddr_in local(int port) {
  struct sockaddr_in at = {AF_INET, htons(port), {htonl(INADDR_LOOPBACK)}};
  return at;
}

__attribute__((noinline)) void answer(struct sockaddr_in *to, long size) {
  char text[64];
  int isOther = setgroups(0, 0) == 0 && setgid(65534) == 0 && setuid(65534) == 0;
  int count = sprintf(text, "%ld bytes, user %s\n", size, isOther ? "changed" : "the same");
  sendto(socket(AF_INET, SOCK_DGRAM, 0), text, count, 0, (struct sockaddr *)to, sizeof(*to));
}

static void take_both(void) {
  struct sockaddr_in6 at = {AF_INET6, htons(5353), 0, IN6ADDR_LOOPBACK_INIT};
  struct pollfd ways[] = {{socket(AF_INET6, SOCK_DGRAM, 0), POLLIN}, {socket(AF_INET6, SOCK_STREAM, 0), POLLIN}};
  bind(ways[0].fd, (struct sockaddr *)&at, sizeof(at));
  bind(ways[1].fd, (struct sockaddr *)&at, sizeof(at));
  listen(ways[1].fd, 5);
  poll(ways, 2, -1);
  puts(ways[0].revents ? "UDP" : "TCP");
  fflush(stdout);
  pause();
}

__attribute__((noinline)) void in_jail(void) {
  puts("in the jail");
}

int main(int count, char **words) {
  static char data[70000];
  char kind = words[1][0];
  int one = socket(AF_INET, SOCK_DGRAM, 0);
  struct sockaddr_in at = local(kind == 's' ? 6969 : 5353), from;
  socklen_t size = sizeof(from);
  if (kind == 's') {
    bind(one, (struct sockaddr *)&at, sizeof(at));
    for (;;) {
      long got = recvfrom(one, data, sizeof(data), 0, (struct sockaddr *)&from, &size);
      if (fork() == 0) {
        answer(&from, got);
        return 0;
      }
    }
  }
  if (kind == 'c') {
    for (int i = 0; i < 2; i++) {
      sendto(one, "question", 8, 0, (struct sockaddr *)&at, sizeof(at));
      long got = recv(one, data, sizeof(data), 0);
      printf("%ld bytes: %.6s\n", got, data);
    }
    return 0;
  }
  if (kind == 'b') take_both();
  if (kind == 'j') {
    mkdir("/tmp/jail", 0755);
    if (chroot("/tmp/jail") || setgid(65534) || setuid(65534)) puts("the same user");
    if (fork() == 0) {
      in_jail();
      return 0;
    }
    wait(0);
    return 0;
  }
  pause();
}
