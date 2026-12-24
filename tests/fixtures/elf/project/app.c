/* sh build.sh */
int greet(int times);
int count(void);
int missing(void);
extern __thread int depth;

int run(void) { return greet(3) + count() + missing() + depth; }
void _start(void) { run(); __builtin_trap(); }
