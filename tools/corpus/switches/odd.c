/* Switches that are rare in normal programs. */
extern int f(int); extern int g(long);
#define C(n) case n: return f(n * 7 + 1);
int negative(int x) { switch (x) { C(-6) C(-5) C(-4) C(-3) C(-2) C(-1) C(0) C(1) } return 0; }
int far(int x) { switch (x) { C(1000) C(1001) C(1002) C(1003) C(1004) C(1006) C(1007) } return 0; }
int holes(int x) { switch (x) { C(1) C(3) C(4) C(9) C(10) C(11) C(15) C(16) C(20) } return 0; }
int byte(unsigned char x) { switch (x) { C(0) C(1) C(2) C(3) C(4) C(5) C(6) C(7) } return 0; }
int schar(signed char x) { switch (x) { C(-3) C(-2) C(-1) C(0) C(1) C(2) C(3) } return 0; }
int wide(long x) { switch (x) { C(10) C(11) C(12) C(13) C(14) C(15) C(16) } return g(x); }
int wideu(unsigned long x) { switch (x) { C(1) C(2) C(3) C(4) C(5) C(6) C(7) } return g(x); }
int masked(unsigned x) { switch (x & 7) { C(0) C(1) C(2) C(3) C(4) C(5) C(6) C(7) } return 0; }
int maskedhole(unsigned x) { switch (x & 15) { C(0) C(1) C(2) C(5) C(6) C(7) C(9) C(15) } return 0; }
int shifted(unsigned x) { switch (x >> 29) { C(0) C(1) C(2) C(3) C(4) C(5) C(6) C(7) } return 0; }
int modulo(unsigned x) { switch (x % 9) { C(0) C(1) C(2) C(3) C(4) C(5) C(6) C(7) C(8) } return 0; }
int sure(int x) { switch (x) { C(0) C(1) C(2) C(3) C(4) C(5) default: __builtin_unreachable(); } }
int field(struct { unsigned a : 3, b : 5; } *p) { switch (p->a) { C(0) C(1) C(2) C(3) C(4) C(5) C(6) C(7) } return p->b; }
int inmemory(int *p) { switch (*p) { C(1) C(2) C(3) C(4) C(5) C(6) C(7) } return *p; }
int twice(int x, int y) { int r = 0; switch (x) { case 0: r = f(1); break; case 1: r = f(9); break; case 2: r = f(3); break; case 3: r = f(8); break; case 4: r = f(2); break; case 5: r = f(77); break; }
  switch (y) { case 0: r += f(1); break; case 1: r ^= f(9); break; case 2: r -= f(3); break; case 3: r *= f(8); break; case 4: r |= f(2); break; case 5: r &= f(77); break; } return r; }
int inside(int x, int y) { switch (x) { C(0) C(1) C(2) C(3) C(4) case 5: switch (y) { C(20) C(21) C(22) C(23) C(24) C(25) C(26) } return 9; } return 1; }
int loop(const unsigned char *p) { int r = 0; for (;;) switch (*p++) { case 0: return r; case 1: r = f(r); break; case 2: r = f(-r); break; case 3: p += *p; break; case 4: r ^= f(3); break; case 5: r = g(r); break; case 6: r += 2; break; case 7: r <<= 1; break; } }
int kept(int x, int y) { int z = f(y); switch (x) { C(0) C(1) C(2) C(3) C(4) C(5) C(6) case 7: return f(z); } return z; }
int early(unsigned x) { if (x > 9) return -1; f(3); switch (x) { C(0) C(1) C(2) C(3) C(4) C(5) C(6) C(7) C(8) C(9) } return 0; }
/* A jump that is not a switch: the program has the addresses of its own labels. */
int interpreter(const unsigned char *p) { static const void *const next[8] = { &&stop, &&one, &&two, &&three, &&four, &&five, &&six, &&seven }; int r = 0;
  goto *next[*p++ & 7];
one: r = f(r); goto *next[*p++ & 7]; two: r = f(-r); goto *next[*p++ & 7]; three: r ^= f(3); goto *next[*p++ & 7]; four: r += 4; goto *next[*p++ & 7];
five: r = g(r); goto *next[*p++ & 7]; six: r <<= 1; goto *next[*p++ & 7]; seven: r -= f(7); goto *next[*p++ & 7]; stop: return r; }
