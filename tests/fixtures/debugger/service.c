/* Does what services do, and what can break the connection of the debugger. */
#include <fcntl.h>
#include <signal.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <unistd.h>

static volatile int ticks;
static void tick(int signal) { ticks++; }

__attribute__((noinline)) int work(int number) {
  write(1, "work\n", 5);
  return number * 2;
}

int main(int count, char **words) {
  int kind = words[1][0];
  if (kind == 'c') { // it closes all that it did not open, also in its child
    if (fork() != 0) {
      for (int i = 3; i < 256; i++) close(i);
      work(1);
      wait(0);
      return 0;
    }
    setsid();
    close_range(3, ~0U, 0);
    work(2);
    int null = open("/dev/null", O_RDWR);
    for (int i = 3; i < 64; i++) if (i != null) dup2(null, i);
    work(3);
  }
  if (kind == 'k') { // it ends all the processes but itself, twice
    for (int i = 0; i < 2; i++) {
      if (fork() == 0) for (;;) pause();
      usleep(50000);
      kill(-1, i == 0 ? SIGTERM : SIGKILL);
      wait(0);
      work(i);
    }
  }
  if (kind == 't') { // a signal comes all the time, also when the debugger has the program
    struct itimerval time = { { 0, 2000 }, { 0, 2000 } };
    signal(SIGALRM, tick);
    setitimer(ITIMER_REAL, &time, 0);
    for (int i = 0; i < 20; i++) {
      for (int before = ticks; ticks < before + 2;);
      work(i);
    }
  }
  return 0;
}
