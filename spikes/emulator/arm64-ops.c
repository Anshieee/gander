// PROTOTYPE. Runs each instruction of ops.S on the real processor and prints the buffer.
#include <stdint.h>
#include <stdio.h>
extern char table[];
int main(int argc, char **argv) {
  int count; sscanf(argv[1], "%d", &count);
  uint64_t s = 88172645463325252u;
  for (int op = 0; op < count; op++) for (int i = 0; i < 100; i++) {
    _Alignas(16) uint8_t b[256];
    for (int k = 0; k < 256; k++) { s ^= s << 13; s ^= s >> 7; s ^= s << 17; b[k] = (uint8_t)s; }
    ((void (*)(uint8_t *))(table + 4 * op))(b);
    printf("%d %d ", op, i);
    for (int k = 0; k < 64; k++) printf("%02x", b[k]);
    puts("");
  }
}
