/* Answers each connection to the port 8080, and never ends. */
#include <arpa/inet.h>
#include <unistd.h>

__attribute__((noinline)) int work(int number) {
  write(2, "work\n", 5);
  return number * 2;
}

int main(int count, char **words) {
  int kind = words[1][0], yes = 1;
  int listener = socket(AF_INET, SOCK_STREAM, 0);
  struct sockaddr_in at = {AF_INET, htons(8080)};
  setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes));
  bind(listener, (struct sockaddr *)&at, sizeof(at));
  listen(listener, 5);
  for (;;) {
    char data[256];
    int connection = accept(listener, 0, 0);
    read(connection, data, sizeof(data));
    if (kind == 's') sleep(2); // it is slow
    work(1);
    if (kind != 'n') write(connection, "answer\n", 7); // or it only closes
    if (kind == 's') read(connection, data, sizeof(data)); // it wants more from the same connection
    close(connection);
  }
}
