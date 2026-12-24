/* sh build.sh */
__thread int depth;

/* Two versions of one function, as in glibc: greet@GREET_1 is for old programs. */
__asm__(".symver greet_old, greet@GREET_1");
__asm__(".symver greet_new, greet@@GREET_2");
int greet_old(int times) { return times; }
int greet_new(int times) { return times * 2; }
