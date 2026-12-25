/* A library and a program that has it inside, without names. To make them again:
   F="-target x86_64-linux-gnu -O2 -fno-sanitize=all -fno-stack-protector -ffunction-sections -fcf-protection=none -fno-builtin"
   zig cc $F -c library.c -o library.o; zig cc $F -DOTHER_VERSION -c library.c -o older.o; zig cc $F -c program.c -o program.o; zig cc $F -c names.c -o a_name_that_is_long_for_an_archive.o
   zig ar rcs libitems.a library.o a_name_that_is_long_for_an_archive.o; zig ar rcs libolder.a older.o a_name_that_is_long_for_an_archive.o
   zig cc $F -static -nostdlib -s program.o library.o a_name_that_is_long_for_an_archive.o -o program; rm *.o */
#define APART __attribute__((noinline))
extern int size_of_name(const char *name);

int item_count;
static unsigned last_key;

APART static unsigned mix(unsigned key, const char *name) {
  for (; *name; name++) key = (key ^ (unsigned char)*name) * 16777619u + (key >> 7);
  return key;
}

/* It has enough code to know it without anything else. */
APART int add_item(const char *name, int *places, int size) {
  unsigned key = mix(2166136261u, name);
  for (int i = 0; i < size; i++) {
    int place = (key + i * i) % size;
    if (places[place] == 0) { places[place] = key | 1; last_key = key; return item_count += size_of_name(name); }
  }
  return -1;
}

/* It is short, and the program has one with the same code. */
APART int max_items(void) { return 64; }

/* Another version of the library has other code here. What uses it says its name. */
APART int remove_item(int *places, int place) {
#ifdef OTHER_VERSION
  if (place < 0) return -2;
#endif
  places[place] = 0;
  return --item_count;
}

APART int replace_item(const char *name, int *places, int size, int place) {
  static int replaced;
  replaced++;
  if (place >= size || place < 0 || replaced > max_items()) return -1;
  remove_item(places, place);
  return add_item(name, places, size);
}

/* Nothing tells these two apart. */
APART int count_even(const int *places, int size) { int n = 0; for (int i = 0; i < size; i += 2) n += places[i] != 0; return n; }
APART int count_pairs(const int *places, int size) { int n = 0; for (int i = 0; i < size; i += 2) n += places[i] != 0; return n; }
