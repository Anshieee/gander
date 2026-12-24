/* Makes other processes, which QEMU leaves without a debugger. */
#include <stdlib.h>
#include <sys/wait.h>
#include <unistd.h>

__attribute__((noinline)) int work(int number) {
  write(1, "work\n", 5);
  return number * 2;
}

int main(int count, char **words) {
  int kind = words[1][0];
  if (kind == 'c') { // two children, and one of them ends with a signal
    for (int i = 1; i <= 2; i++) {
      if (fork() == 0) {
        work(i);
        if (i == 2) *(volatile int *)0 = 1;
        _exit(0);
      }
      wait(0);
    }
    return work(3);
  }
  if (kind == 'd' && fork() != 0) exit(0); // the program ends, and its child goes on
  if (kind == 'w') fork();
  usleep(100000);
  work(4);
  for (;;) pause();
}
