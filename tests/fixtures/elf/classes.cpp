/* gcc 13, without symbols:
   g++ -O1 -s -fPIC -shared -fvisibility=hidden -fcf-protection=none -Wl,--build-id classes.cpp -o classes.so
   g++ -O1 -s -no-pie -fcf-protection=none -Wl,--build-id classes.cpp -o classes */
#include <stdexcept>

struct Shape {
  virtual ~Shape() {}
  virtual int area() const = 0;
  virtual int sides() const { return 4; }
};
struct Square : Shape {
  int side = 3;
  int area() const override { return side * side; }
};
struct Named {
  virtual const char *name() const { return "named"; }
  long id = 7;
};
/* It has two tables, one for each base. */
struct Label final : Square, Named {
  int area() const override { return side + 1; }
  const char *name() const override { return "label"; }
};
/* Its base is in another library. */
struct Problem : std::runtime_error {
  Problem() : std::runtime_error("problem") {}
  const char *what() const noexcept override { return "what"; }
};

__attribute__((visibility("default"))) int use(Shape *shape, Named *named) {
  if (!shape) throw Problem();
  return shape->area() + shape->sides() + named->name()[0];
}
__attribute__((visibility("default"))) Shape *make(int kind) { return kind ? new Square : new Label; }

int main(int count, char **) {
  Label label;
  return use(make(count), &label);
}
