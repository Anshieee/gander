/* sh build.sh */
__asm__(".symver greet, greet@GREET_1");
int greet(int times);
int count(void) { return greet(1) + 1; }
