#define _GNU_SOURCE
#include <malloc.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
/* Prints each block, and the core dump must show the same. With an argument it writes over the end of a block first. */
static void note(const char *who, void *p, size_t size, const char *state) { printf("%s %p %zu %s\n", who, p, malloc_usable_size(p), state); (void)size; }
static pthread_barrier_t ready;
static void *work(void *unused) {
  char *a = malloc(40), *b = malloc(3000);
  strcpy(a, "text of the thread"); memset(b, 'B', 3000);
  note("thread", a, 40, "used"); note("thread", b, 3000, "used");
  pthread_barrier_wait(&ready); pause(); return unused;
}
int main(int count, char **arguments) {
  (void)arguments;
  setvbuf(stdout, NULL, _IONBF, 0);
  char *first = malloc(24), *cached = malloc(100), *used = malloc(200), *big = malloc(2000), *wall = malloc(50), *huge = malloc(300000);
  strcpy(first, "the first block"); strcpy(used, "a block in use"); strcpy(wall, "wall"); strcpy(huge, "from mmap");
  note("main", first, 24, "used"); note("main", cached, 100, "cached"); note("main", used, 200, "used"); note("main", big, 2000, "free"); note("main", wall, 50, "used"); note("mmap", huge, 300000, "used");
  free(cached); free(big);
  pthread_barrier_init(&ready, NULL, 2);
  pthread_t thread; pthread_create(&thread, NULL, work, NULL); pthread_barrier_wait(&ready);
  if (count > 1) memset(used, 'A', 200 + 24);
  abort();
}
