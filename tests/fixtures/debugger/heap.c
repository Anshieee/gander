/* Writes to the heap in good and bad ways. */
#define _GNU_SOURCE
#include <malloc.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/wait.h>
#include <unistd.h>

#define KEEP(memory) __asm__ volatile("" :: "r"(memory) : "memory")

__attribute__((noinline)) static char *make(size_t size) {
  char *made = malloc(size);
  KEEP(made);
  return made;
}

__attribute__((noinline)) static void drop(char *memory) {
  free(memory);
  KEEP(memory);
}

__attribute__((noinline)) static void fill(char *to, int count) {
  for (int i = 0; i < count; i++) {
    to[i] = 'x';
    KEEP(to);
  }
}

static void *work(void *seed) {
  unsigned state = (unsigned)(size_t)seed;
  char *blocks[32] = {0};
  size_t sizes[32] = {0};
  for (int i = 0; i < 3000; i++) {
    int at = rand_r(&state) % 32;
    size_t size = rand_r(&state) % (i % 50 == 0 ? 300000 : 700);
    switch (rand_r(&state) % 5) {
      case 0: free(blocks[at]); blocks[at] = malloc(size); break;
      case 1: free(blocks[at]); blocks[at] = calloc(1, size); break;
      case 2: blocks[at] = realloc(blocks[at], size + 1); size++; break;
      case 3: free(blocks[at]); if (posix_memalign((void **)&blocks[at], 64, size)) abort(); break;
      case 4: free(blocks[at]); blocks[at] = malloc(size); size = malloc_usable_size(blocks[at]); break;
    }
    sizes[at] = size;
    memset(blocks[at], i, sizes[at]);
  }
  for (int i = 0; i < 32; i++) free(blocks[i]);
  return 0;
}

int main(int count, char **words) {
  int kind = words[1][0];
  if (kind == 'a') { // three bytes after the end, one after another
    char *memory = make(24);
    fill(memory, 27);
  }
  if (kind == 'f') { // after free
    char *memory = make(100);
    drop(memory);
    memory[40] = 1;
    KEEP(memory);
  }
  if (kind == 'b') { // before the start
    char *memory = make(64);
    memory[-1] = 0;
    KEEP(memory);
  }
  if (kind == 'l') { // a function of libc writes the zero of the text
    char *memory = make(5);
    strcpy(memory, words[2]);
    KEEP(memory);
  }
  if (kind == 's') { // the system writes
    char *memory = make(16);
    int pipes[2];
    if (pipe(pipes) || write(pipes[1], "0123456789abcdefXYZ", 19) != 19) return 1;
    if (read(pipes[0], memory, 100) != 19) return 1;
  }
  if (kind == 'p') { // in a process that fork made
    char *memory = make(24);
    if (fork() == 0) {
      fill(memory, 25);
      _exit(0);
    }
    wait(0);
    fill(memory, 24);
  }
  if (kind == 'g') { // nothing is wrong
    pthread_t threads[4];
    for (size_t round = 0; round < 3; round++) {
      for (size_t i = 0; i < 4; i++) pthread_create(&threads[i], 0, work, (void *)(round * 4 + i + 1));
      for (int i = 0; i < 4; i++) pthread_join(threads[i], 0);
    }
    char *large = make(1 << 20); // free gives it back to the system, and mmap can get the same place
    drop(large);
    for (int i = 0; i < 4; i++) memset(mmap(0, 1 << 20, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0), 1, 1 << 20);
    malloc_trim(0);
    char *line = 0;
    size_t size = 0;
    FILE *file = tmpfile();
    for (int i = 0; i < 1000; i++) fprintf(file, "%0*d\n", i, i);
    rewind(file);
    while (getline(&line, &size, file) > 0) KEEP(line);
    fclose(file);
    if (fork() == 0) exit(work((void *)99) != 0);
    wait(0);
  }
  _exit(0); // the damage must not end it
}
