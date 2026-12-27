/*
 * It crashes after an index that is too large, in a table (without words) or in the stack (with one), or with a null pointer (with two).
 * zig cc -target x86_64-linux-gnu.2.31 -O1 -g0 -fstack-protector-all -fno-sanitize=all overflows.c -o overflows
 */
#define KEEP __attribute__((noinline))
int table[16];
KEEP void fill(int count) { for (int i = 0; i < count; i++) table[i] = i; }
KEEP void set(int at) { table[at] = 7; }
KEEP void copy(char *to, const char *from, int size) { for (int i = 0; i < size; i++) to[i] = from[i]; }
KEEP int parse(const char *text, int size) { char place[8]; copy(place, text, size); return place[0]; }
KEEP int first(const int *all, int at) { return all[at]; }
int main(int count, char **words) {
  static const char text[17] = "AAAAAAAAAAAAAAAA";
  if (count == 2) return parse(text, 16);
  if (count == 3) return first(0, 5);
  if (count == 4) set(0x10000000);
  fill(0x10000000);
  return table[3];
}
