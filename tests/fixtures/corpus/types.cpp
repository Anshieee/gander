#include <stddef.h>
struct Base { virtual ~Base() {} virtual int f() = 0; };
template <class T> struct Box : Base { T value; int f() override { return sizeof(T); } union { int a; float b; }; int bits : 3; };
enum class Color : unsigned char { red, green }; using Text = decltype(nullptr);
Box<int> box; Box<Color> color; Text text; int Box<int>::*member = &Box<int>::value; int (Base::*method)() = &Base::f;
int use(Box<Color>&& c, const volatile int* restrict_, char8_t u, char16_t v, char32_t w, __int128 big, long double l, _Complex double z) { int vla[c.f()]; return vla[0] + c.f() + *restrict_; }
