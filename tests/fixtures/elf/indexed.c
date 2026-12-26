/*
 * Accesses with an index, without debug information. In `indexed` the instructions have the addresses, and in `indexed.so` a register has them.
 * zig cc -target x86_64-linux-gnu -O1 -g0 -fno-sanitize=all -fno-pie -nostdlib -static -Wl,-e,letter indexed.c -o indexed
 * zig cc -target x86_64-linux-gnu -O1 -g0 -fno-sanitize=all -fPIC -fvisibility=hidden -shared -nostdlib indexed.c -o indexed.so
 * `indexed-types` is `indexed` with -g -ffile-prefix-map=$PWD=/src in place of -g0.
 */
#define EXPORT __attribute__((visibility("default"), noinline))
struct item { long id; long count; };
struct item items[40];
long before[4] = {1, 2, 3, 4};
long numbers[50] = {5};
static const char digits[] = "0123456789abcdef";
struct { long id; long parts[60]; } record;

EXPORT char letter(unsigned i) { return digits[i & 15]; }
EXPORT long number(long i) { return numbers[i]; }
/* The address in the instruction is before the table, in another variable. */
EXPORT long previous(long i) { return numbers[i - 1]; }
EXPORT long count(long i) { return items[i].count; }
EXPORT void part(long i, long value) { record.parts[i] = value; }
EXPORT long *place(long i) { return &numbers[i]; }
/* The index is not one of a variable. */
EXPORT long given(long *all, long i) { return all[i + 512]; }
EXPORT long sum(long from) { long all = 0; for (long i = from; i < 50; i++) all += numbers[i] * numbers[49 - i]; return all; }
