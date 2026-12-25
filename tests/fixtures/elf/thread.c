/*
 * Variables that each thread has.
 * zig cc -target x86_64-linux-gnu.2.36 -O1 -g -fno-sanitize=all -ffile-prefix-map=$PWD=/src -fPIC -shared thread.c -o thread.so
 * zig cc -target x86_64-linux-musl -O1 -g -fno-sanitize=all -ffile-prefix-map=$PWD=/src -nostdlib -static -DPROGRAM thread.c -o thread
 */
static int numbers[3] = {7, 8, 9};
__thread int *where = &numbers[1];
__thread int count = 5;
__thread long zero __attribute__((aligned(64)));

int next(int by) { zero = by; return count += by; }
int through(void) { return *where; }
long aligned(void) { return (long)&zero % 64; }

#ifdef PROGRAM
void _start(void) { next(through() + aligned()); }
#else
extern __thread int outside __attribute__((tls_model("initial-exec")));
int use_outside(void) { return outside; }
#endif
