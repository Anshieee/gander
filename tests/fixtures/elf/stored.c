/*
 * Addresses that the code stores, compares and pushes as numbers, which only happens in a program that never moves.
 * zig cc -target x86_64-linux-gnu -O2 -g0 -fno-sanitize=all -fno-pie -nostdlib -static -Wl,-e,install stored.c -o stored
 */
#define KEEP __attribute__((noinline))
struct node { struct node *next; void (*run)(void); const char *name; };
struct node list;
void (*handler)(void);
volatile int runs;

KEEP void quiet(void) { runs = 0; }
KEEP void loud(void) { runs++; }
/* The variable and the function are both in the instruction. */
KEEP void install(void) { handler = loud; }
KEEP void fill(struct node *node) { node->run = quiet; node->name = "worker"; }
KEEP int is_quiet(struct node *node) { return node->run == quiet; }
/* It writes the address of the list in the list. */
KEEP void empty(void) { list.next = &list; }
KEEP long many(long a, long b, long c, long d, long e, long f, void (*run)(void), long g) { run(); return a + b + c + d + e + f + g; }
KEEP long pass(long a) { return many(a, a, a, a, a, a, loud, a) + 1; }
