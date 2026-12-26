/*
 * It goes to a bad address: a function returns to it (without words), or calls it (with one).
 * zig cc -target x86_64-linux-gnu.2.31 -O1 -g0 -fno-stack-protector -fno-sanitize=all -fno-pie -no-pie returns.c -o returns
 */
#define KEEP __attribute__((noinline))
KEEP void copy(char *to, const char *from, int size) { for (int i = 0; i < size; i++) to[i] = from[i]; }
KEEP int parse(const char *text, int size) { char place[8]; copy(place, text, size); return place[0]; }
static void (*volatile bad)(void) = (void (*)(void))0x123456;
KEEP int call(void) { bad(); return 3; }
int main(int count, char **words) {
  static const char text[49] = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  return count > 1 ? call() : parse(text, 48);
}
