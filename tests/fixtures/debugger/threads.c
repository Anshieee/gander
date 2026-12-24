#define _GNU_SOURCE
#include <pthread.h>
#include <unistd.h>

static pthread_barrier_t ready;

__attribute__((noinline)) int work(int n) { return n * 2; }

static void *worker(void *n) {
  pthread_barrier_wait(&ready);
  return (void *)(long)(work(4) + work(5));
}

static void *sleeper(void *n) {
  pthread_barrier_wait(&ready);
  for (;;) pause();
}

int main(void) {
  pthread_t threads[2];
  void *result;
  pthread_barrier_init(&ready, 0, 2);
  pthread_create(&threads[0], 0, sleeper, 0);
  pthread_setname_np(threads[0], "a<sleeper>");
  pthread_create(&threads[1], 0, worker, 0);
  pthread_join(threads[1], &result);
  usleep(50000); // the sleeper has time to wake up
  return (int)(long)result;
}
