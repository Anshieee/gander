/*
 * A function with code that runs rarely, which GCC moves to `name.cold`. On Linux:
 * gcc -O2 -g -ffile-prefix-map=$PWD=/src -fPIC -shared -nostdlib -fcf-protection=none -fno-stack-protector -Wl,--build-id=none cold.c -o cold.so
 * strip cold.so -o cold-stripped.so
 */
struct entry {
  long key;
  const char *name;
  int used;
};

void prepare(struct entry *entry);
__attribute__((cold)) void report(const char *name, long key);

int total;

/* The rare code uses the registers of the rest, and goes back to it. */
int update(struct entry *entry, int limit) {
  prepare(entry);
  if (entry->used > limit) {
    report(entry->name, entry->key);
    entry->used = limit;
  }
  total += entry->used;
  return entry->used;
}
