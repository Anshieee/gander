/* zig cc -target x86_64-linux-gnu -O1 -fPIC -shared -Wl,-z,undefs cases.c -o cases.so -s */
int work(int);

/* The first case is not 0, so the code subtracts it. 13 has no case, and three values have the same one. */
int from10(int value) {
  switch (value) {
    case 10: return work(1);
    case 11: return work(2) + 1;
    case 12: case 14: case 15: return work(3) * 3;
    case 16: return work(4) - 4;
    default: return -1;
  }
}

int fromMinus2(int value) {
  switch (value) {
    case -2: return work(1);
    case -1: return work(2) + 1;
    case 0: return work(3) * 3;
    case 1: return work(4) - 4;
    case 2: return work(5) ^ 5;
    default: return -1;
  }
}

/* Two switches in one function. */
int both(unsigned char letter, long number) {
  int sum = 0;
  switch (letter) {
    case 'a': sum = work(1); break;
    case 'b': sum = work(2) + 1; break;
    case 'c': sum = work(3) * 3; break;
    case 'd': sum = work(4) - 4; break;
    case 'e': sum = work(5) ^ 5; break;
  }
  switch (number) {
    case 1: return sum + work(6);
    case 2: return sum - work(7);
    case 3: return sum * work(8);
    case 4: return sum ^ work(9);
    case 5: return sum | work(10);
    default: return sum;
  }
}
