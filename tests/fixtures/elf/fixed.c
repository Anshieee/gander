// Two versions of a library, where the new one has a fix, a struct with one more field, and other lines and another folder for the source.
//   mk() { clang --target=x86_64-linux-gnu -O1 -fPIC -fno-stack-protector -fno-asynchronous-unwind-tables -c $2 -o fixed.o fixed.c && ld.lld -shared -s -o $1 fixed.o; rm fixed.o; }
//   mk fixed-old.so; mk fixed-new.so -DNEW
#ifdef NEW
#define PICK(before, after) after
#else
#define PICK(before, after) before
#endif
#define PUBLIC __attribute__((visibility("default")))
#define FILE PICK("/build/thing-a1/src/thing.c", "/build/thing-b2/src/thing.c")

void ext(int);
void say(const char *, int);
void __assert_fail(const char *, const char *, unsigned, const char *) __attribute__((noreturn));
void put_error(int, int, int, const char *, int);
void trace(const char *, const char *, const char *, int);

// Only the lines and the folder of the source are others: the same code.
PUBLIC int lines(int a) {
  if (a == 7) __assert_fail("a != 7", FILE, PICK(120, 131), "lines");
  if (a == 9) put_error(1, 2, a, FILE, PICK(122, 133));
  trace("%s[%s]:%d", FILE, "lines", PICK(125, 136));
  trace("%s[%s]:%d", FILE, "ab", PICK(126, 137));
  return a * 3;
}

// A number after a text that is not a source is a change.
PUBLIC int number(int a) { say("size", PICK(120, 131)); ext(a * 5); return a * 5; }

// A new comparison, with its message.
PUBLIC int copies(char *to, const char *from, unsigned size) {
  if (size == 0) return 1;
#ifdef NEW
  if (size > 0x1000) { say("chunk of %d bytes is too long", size); return -1; }
#endif
  for (unsigned i = 0; i < size; i++) to[i] = from[i];
  ext(size);
  return 0;
}

// The limit is there in both, and the new one compares without the sign.
PUBLIC int limits(int a) { if (PICK(a > 0x200, (unsigned)a > 0x200)) { ext(1); ext(2); return 7; } ext(a); return 8; }

// The new one also refuses the number that is equal to the limit.
PUBLIC int edge(int a, int max) { if (PICK(a > max, a >= max)) { ext(3); ext(4); return 5; } ext(a); return 6; }

// Another limit is not a new comparison.
PUBLIC int grows(int a) { ext(a * 6); if (a == PICK(0x20, 0x30)) { ext(5); ext(6); return 4; } ext(a); return 3; }

// All that use the field `end` read it 8 bytes later.
struct thing { long start;
#ifdef NEW
  long added;
#endif
  long end, all[4]; };
PUBLIC long field_a(struct thing *t) { ext(11); return t->end * 3; }
PUBLIC long field_b(struct thing *t) { ext(12); return t->end * 5; }
PUBLIC long field_c(struct thing *t) { ext(13); return t->end * 7; }

// Only this one reads another element.
PUBLIC int element(const int *all) { ext(14); return all[PICK(20, 19)] * 9; }
