/*
 * The same pointers, in each format that a linker has for them.
 * zig cc -target x86_64-linux-gnu.2.36 -O1 -nostdlib -fPIC -c relocations.c
 * ld.lld -s relocations.o -o relocations-static
 * ld.lld -s -shared -z pack-relative-relocs relocations.o -o relocations-relr.so
 * ld.lld -s -shared --pack-dyn-relocs=android relocations.o -o relocations-android.so
 */
extern void outside(void) __attribute__((weak));

__attribute__((noinline)) static int one(void) { return 1; }
__attribute__((noinline)) static int two(void) { return 2; }

/* More than 63 in a row, so that RELR needs a second bitmap. The gap gives it bits that are 0. */
#define EIGHT one, two, one, two, one, two, one, two
int (*const volatile table[])(void) = { EIGHT, EIGHT, EIGHT, EIGHT, EIGHT, EIGHT, EIGHT, EIGHT, EIGHT, 0, 0, 0, two };
void (*volatile from_outside)(void) = outside;

static int (*choose(void))(void) { return table[0] == one ? one : two; }
int chosen(void) __attribute__((ifunc("choose")));

void _start(void) { table[chosen()](); }
