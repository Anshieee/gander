/* A program with a thread that waits while the first one crashes. */
#include <pthread.h>
#include <unistd.h>
static const char message[] = "a string that is only in the file";
static double numbers[2] = { 1.5, 2.5 };
char *volatile shown;
static void *wait_here(void *given) { pause(); return given; }
__attribute__((noinline)) double crash(double x, int *where) { shown = (char *)message; *where = 7; return x; }
int main(void) {
  pthread_t other;
  pthread_attr_t small;
  pthread_attr_init(&small);
  pthread_attr_setstacksize(&small, 65536);
  pthread_create(&other, &small, wait_here, numbers);
  usleep(50000);
  return (int)crash(numbers[1], (int *)0x10);
}
