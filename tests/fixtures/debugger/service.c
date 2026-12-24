/* Does what services do, and what can break the connection of the debugger. */
#define _GNU_SOURCE
#include <fcntl.h>
#include <pthread.h>
#include <setjmp.h>
#include <signal.h>
#include <sys/mman.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <unistd.h>

static volatile int ticks;
static void tick(int signal) { ticks++; }
static void *fail(void *memory) { *(volatile int *)memory = 1; return 0; }
static sigjmp_buf before;
static void leave(int signal) { siglongjmp(before, 1); }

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
  if (kind == 's') { // it has functions for signals that a debugger also uses, or that gdb has no number for
    int kinds[] = { SIGINT, SIGTRAP, SIGSTKFLT };
    for (int i = 0; i < 3; i++) {
      signal(kinds[i], tick);
      raise(kinds[i]);
      work(ticks);
    }
    __asm__("int3");
    work(ticks);
    int file = open("/tmp/empty", O_CREAT | O_RDWR, 0600); // the memory has nothing behind it
    volatile char *memory = mmap(0, 4096, PROT_READ | PROT_WRITE, MAP_SHARED, file, 0);
    signal(SIGBUS, leave);
    if (sigsetjmp(before, 1) == 0) *memory = 1;
    work(5);
  }
  if (kind == 'r') { // each child ends while another thread of it fails
    for (int i = 0; i < 40; i++) {
      if (fork() == 0) {
        pthread_t thread;
        pthread_create(&thread, 0, fail, 0);
        usleep(i * 20);
        _exit(0);
      }
    }
    while (wait(0) > 0);
    work(6);
  }
  return 0;
}
