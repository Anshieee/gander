/* zig c++ -target x86_64-linux-gnu -O1 -fPIC -shared -nostdlib++ -Wl,-z,undefs switches.cpp -o switches.so -s */
extern "C" int work(int);

/* The program compares the value before it uses the table. */
extern "C" int checked(int value) {
  switch (value) {
    case 0: return work(10);
    case 1: return work(21) + 1;
    case 2: return work(32) * 3;
    case 3: return work(43) - 4;
    case 4: return work(54) ^ 5;
    default: return -1;
  }
}

/* The compiler knows that there are no other values, so there is no comparison. */
extern "C" int unchecked(unsigned value) {
  switch (value) {
    case 0: return work(1) + 7;
    case 1: return work(2) * 7;
    case 2: return work(3) - 7;
    case 3: return work(4) ^ 7;
    case 4: return work(5) | 7;
    default: __builtin_unreachable();
  }
}

extern "C" int catches(int value) {
  try {
    return work(value);
  } catch (int number) {
    return number + 100;
  }
}

/* Only the pointer reaches this function. */
static int byPointer(int value) { return value * 77; }
extern "C" int (*const handler)(int) = byPointer;
