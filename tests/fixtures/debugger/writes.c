/* Writes to memory in all the ways that a program can. */
#define _GNU_SOURCE
#include <pthread.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <unistd.h>

volatile long counter;
char name[16];

static volatile int ticks;
static void tick(int signal) { ticks++; }

static void *add(void *memory) {
  for (int i = 0; i < 25; i++) {
    __atomic_fetch_add(&counter, 1, __ATOMIC_SEQ_CST);
    for (int j = 0; j < 1000; j++) ticks += 0;
  }
  return 0;
}

int main(int count, char **words) {
  int kind = words[1][0];
  if (kind == 'o') { // one after another
    counter++;
    counter = 1; // the same number
    if (fork() == 0) {
      counter = 3;
      _exit(0);
    }
    wait(0);
    counter = 2;
  }
  if (kind == 'n') { // not one number
    __asm__ volatile("movups %1, %%xmm0; movups %%xmm0, %0" : "=m"(name) : "m"(*"hello, world 12") : "xmm0");
    void *to = name;
    const void *from = "abc";
    long size = 2;
    __asm__ volatile("rep movsb" : "+D"(to), "+S"(from), "+c"(size) :: "memory");
    int pipes[2];
    pipe(pipes);
    write(pipes[1], "xyz", 3);
    read(pipes[0], name + 4, 3); // the system writes it
  }
  if (kind == 't') { // eight threads at the same moment, and a signal all the time
    signal(SIGALRM, tick);
    struct itimerval often = {{0, 3000}, {0, 3000}};
    setitimer(ITIMER_REAL, &often, 0);
    pthread_t threads[8];
    for (int i = 0; i < 8; i++) pthread_create(&threads[i], 0, add, 0);
    for (int i = 0; i < 8; i++) pthread_join(threads[i], 0);
  }
  return 0;
}
