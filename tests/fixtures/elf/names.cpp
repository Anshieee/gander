/* gcc 13: g++ -O2 -fPIC -shared -nostdlib -fcf-protection=none -Wl,--build-id names.cpp -o names.so
   It has no debug information, so its names only come from the symbols. */
void operator delete(void *, unsigned long);
[[noreturn, gnu::cold]] void fail(const char *);

struct Shape {
  virtual ~Shape();
  virtual int area() const = 0;
};
Shape::~Shape() {}

struct Square : Shape {
  int side;
  int area() const override;
  void grow(int by);
  void grow(const Square *by);
};
int Square::area() const { return side * side; }
void Square::grow(int by) { side += by; }
/* The compiler moves the call that never returns to `.cold`. */
void Square::grow(const Square *by) {
  if (!by) { fail("nothing"); }
  side += by->side;
}

template <typename Value> __attribute__((noinline)) Value larger(Value a, Value b) { return a > b ? a : b; }
int use(int a, int b) { return larger(a, b) + larger<long>(a, b); }
