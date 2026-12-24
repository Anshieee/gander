extern __thread int far; __thread int near = 3; static __thread int own = 4;
__attribute__((visibility("internal"))) int inner(void) { return own; }
int get(void) { return far + near + own + inner(); }
