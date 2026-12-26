/* Talks with UDP. `server`: answers one message to the port 6969 from another port, as TFTP does, in a process of another user.
   `client`: asks the port 5353. `nothing`: only waits. */
#include <arpa/inet.h>
#include <grp.h>
#include <stdio.h>
#include <string.h>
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
    sendto(one, "question", 8, 0, (struct sockaddr *)&at, sizeof(at));
    long got = recv(one, data, sizeof(data), 0);
    printf("%ld bytes: %.6s\n", got, data);
    return 0;
  }
  pause();
}
