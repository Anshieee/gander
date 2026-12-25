/* zig c++ -target x86_64-linux-gnu -shared -fPIC -O2 -g -ffile-prefix-map=$PWD=/src -fno-sanitize=all -fno-exceptions -fno-rtti -nostdlib++ methods.cpp -o methods.so */
#define KEEP __attribute__((noinline, visibility("default")))

namespace gfx {
struct Text { char letters[32]; long size; };
struct Shape {
  long width, height;
  Shape *next;

  KEEP Shape(long size);
  KEEP long area() const;
  KEEP void grow(int by, const Shape &other, Text *name);
  KEEP Text describe(int kind);
  KEEP Shape &chain(Shape *after);
  KEEP static long smallest(const Shape *first);
  KEEP static Text title(const Shape &of);
  KEEP static long trace(const char *text);
  KEEP Text copy() const;
  KEEP static Text parse(const Text &from);
  KEEP Text title() const;
};
Shape::Shape(long size) : width(size), height(size), next(nullptr) {}
long Shape::area() const { return width * height; }
/* The name does not prove that it is a method. It reads one register more than its parameters. */
void Shape::grow(int by, const Shape &other, Text *name) { width += by * other.width; name->size = height; }
/* The caller gives the place for the result in rdi, so the object is in rsi. */
Text Shape::describe(int kind) { return {{}, width + kind}; }
/* It gives back its object, so it looks as a function with a place for its result. */
Shape &Shape::chain(Shape *after) { next = after; return *this; }
long Shape::smallest(const Shape *first) { return first->width; }
/* It also reads one register more than its parameters, and it has no object. */
Text Shape::title(const Shape &of) { return {{}, of.height}; }
}

/* Not a method, and the name does not say what it returns. */
KEEP long measure(double scale, gfx::Shape *shape) { return shape->height * (long)scale; }
KEEP gfx::Text label(gfx::Shape *shape) { return {{}, shape->height}; }

template <typename Item> struct Box { Item item; KEEP long get(long more) { return item + more; } };
template struct Box<long>;

/* It jumps to `label`, so nothing shows that rdi has the place for the result. */
KEEP gfx::Text jump(gfx::Shape *shape, int unused) { return label(shape); }

/* A record with a pointer to a function inside, and a pointer to a method, take two registers. */
template <typename Call> struct Holder { Call call; long more; };
KEEP long hold(Holder<long (*)(int)> held, gfx::Shape *shape) { return held.more + shape->width; }
KEEP long pick(void (gfx::Shape::*method)(int, const gfx::Shape &, gfx::Text *), gfx::Shape *shape) { return shape->width + (method != nullptr); }

/* A function with `...` saves the registers of all the arguments that it can have, and `trace` writes only the first one. */
extern "C" KEEP long print(const char *format, ...) {
  __builtin_va_list all;
  __builtin_va_start(all, format);
  long sum = 0;
  while (*format++) sum += __builtin_va_arg(all, long);
  __builtin_va_end(all);
  return sum;
}
long gfx::Shape::trace(const char *text) { return print(text) + 1; }

/* As GCC does it: `count` does not write r8, so the place for the result stays there. */
extern "C" KEEP long count(long number) { return number + 1; }
__attribute__((naked)) gfx::Text gfx::Shape::copy() const { asm("mov %rdi, %r8\n mov 8(%rsi), %rdi\n call count\n mov %rax, 32(%r8)\n mov %r8, %rax\n ret"); }

/* It keeps the place for the result on the stack, in a way that gander does not follow. */
__attribute__((naked)) gfx::Text gfx::Shape::parse(const Text &from) {
  asm("sub $24, %rsp\n xor %ecx, %ecx\n mov %rdi, 8(%rsp,%rcx,8)\n mov 32(%rsi), %rdx\n mov %rdx, 32(%rdi)\n mov 8(%rsp), %rax\n add $24, %rsp\n ret");
}

/* As GCC does it: `memcpy` gives back its first argument, so rax has the place for the result. */
__attribute__((naked)) gfx::Text gfx::Shape::title() const { asm("sub $8, %rsp\n mov 16(%rsi), %rsi\n mov $40, %edx\n call memcpy@PLT\n add $8, %rsp\n ret"); }

/* The two variables have the same place in the stack. */
KEEP void write(gfx::Text *text) { text->size = 1; }
extern "C" KEEP void clear(void *bytes) { *(char *)bytes = 0; }
extern "C" KEEP long reuse() {
  long size;
  { gfx::Text text; write(&text); size = text.size; }
  { char bytes[sizeof(gfx::Text)]; clear(bytes); size += bytes[0]; }
  return size;
}

/* Only one branch treats the shape as a `Round`. The other one gives it to a function without types in its name. */
struct Round : gfx::Shape { long radius; KEEP long turn() const; };
long Round::turn() const { return radius; }
extern "C" KEEP long peek(const gfx::Shape *shape) { return shape->height; }
KEEP long choose(const gfx::Shape *shape, int kind) { return kind == 1 ? ((const Round *)shape)->turn() + 1 : peek(shape) + 2; }

/* The name does not prove that it is a method, but its class starts with a `Shape`. */
struct Ring : gfx::Shape { long inside; KEEP Ring &open(); };
Ring &Ring::open() { inside = area(); return *this; }

/* `gfx` could be a class, so the name does not prove where the shape is. But it says that there is no `Round`. */
namespace gfx { KEEP long weigh(const Shape *shape) { return shape->next ? ((const Round *)shape)->turn() + 1 : 2; } }

/* It gives the address of a member. */
extern "C" KEEP long read_long(const long *number) { return *number; }
KEEP long tall(const gfx::Shape *shape) { return read_long(&shape->height) + 1; }

/* It has no types in its name, and learns from what it calls. */
extern "C" KEEP long total(gfx::Shape *shape) { return shape->area() + shape->width; }

namespace gfx {
/* The constructor for a class that comes from this one also gets a table in rsi. */
struct Layer : virtual Shape {
  long depth;
  KEEP Layer(Text *name, int unused) : Shape(1), depth(name->size) {}
};
}
KEEP long stack(gfx::Text *name) { return gfx::Layer(name, 0).depth; }
struct Page : gfx::Layer { KEEP Page(gfx::Text *name) : gfx::Shape(2), gfx::Layer(name, 0) {} };
KEEP long book(gfx::Text *name) { return Page(name).depth; }
