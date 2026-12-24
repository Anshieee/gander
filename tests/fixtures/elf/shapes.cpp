/* zig c++ -target x86_64-linux-gnu -O1 -g -ffile-prefix-map=$PWD=/src -fPIC -shared -nostdlib++ -ffunction-sections -Wl,--gc-sections shapes.cpp -o shapes.so
   llvm-objcopy --compress-debug-sections=zlib shapes.so shapes-zlib.so
   GNU objcopy 2.42 --compress-debug-sections=zlib-gnu shapes.so shapes-zlib-gnu.so
   GNU objcopy 2.42 --only-keep-debug shapes.so shapes.debug */
namespace shapes {
struct Square {
  int side;
  int area() const;
};
int Square::area() const {
  return side * side;
}
namespace {
__attribute__((noinline)) int twice(int value) { return value * 2; }
}
}

/* The linker removes this function, but its debug information stays. */
__attribute__((visibility("hidden"))) int removed(int value) { return value + 1; }

extern "C" int total(const shapes::Square *square) {
  return shapes::twice(square->area());
}
