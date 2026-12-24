// PROTOTYPE. Functions to emulate. All have the same signature.
// With -DNATIVE this is also a program that prints the correct answers.
#include <stdint.h>
typedef uint8_t u8; typedef uint32_t u32; typedef uint64_t u64;
#define KEEP __attribute__((noinline, used, visibility("default")))

KEEP u64 crc(u8 *p, u64 n, u64 x) {
  u32 c = ~(u32)x;
  for (u64 i = 0; i < n; i++) { c ^= p[i]; for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xedb88320u & -(c & 1)); }
  return ~c;
}
KEEP u64 sort(u8 *p, u64 n, u64 x) {
  for (u64 i = 1; i < n; i++) { u8 v = p[i]; u64 j = i; while (j && p[j - 1] > v) { p[j] = p[j - 1]; j--; } p[j] = v; }
  return p[x % n];
}
KEEP u64 divide(u8 *p, u64 n, u64 x) {
  u64 r = x; int64_t s = (int64_t)(x << 1);
  for (u64 i = 0; i < n; i++) { u64 d = p[i] | 1; r += x / d + x % (d + i); s = s / -(int64_t)d + (int64_t)i * 7919; }
  return r ^ (u64)s ^ (u64)(((unsigned __int128)r * x) >> 64);
}
KEEP u64 floats(u8 *p, u64 n, u64 x) {
  double a = (double)(x & 0xffff), b = 1.5; float f = 0.25f;
  for (u64 i = 0; i < n; i++) { a = a * 1.0001 + p[i]; b += __builtin_sqrt(a) / (i + 1); f = f * 0.99f + (float)b; }
  return (u64)(a * 16) ^ (u64)(b * 16) ^ (u64)(f * 16);
}
KEEP u64 vectors(u8 *p, u64 n, u64 x) {
  u32 total = 0; for (u64 i = 0; i < n; i++) { p[i] = (u8)(p[i] * 3 + (u8)x); total += p[i]; }
  return total;
}
KEEP u64 bits(u8 *p, u64 n, u64 x) {
  for (u64 i = 0; i < n; i++) {
    x ^= p[i]; x = (x << (p[i] & 63)) | (x >> (-p[i] & 63));
    x += __builtin_popcountll(x) + __builtin_ctzll(x | 256) + __builtin_clzll(x | 1); x = __builtin_bswap64(x) * 0x9e3779b97f4a7c15u;
  }
  return x;
}
KEEP u64 crash(u8 *p, u64 n, u64 x) { return *(volatile u32 *)(p[0] * 0 + x + n * 0); }

#ifdef NATIVE
#include <stdio.h>
int main(void) {
  u64 (*all[])(u8 *, u64, u64) = {crc, sort, divide, floats, vectors, bits};
  const char *names[] = {"crc", "sort", "divide", "floats", "vectors", "bits"};
  for (int f = 0; f < 6; f++) { u64 s = 88172645463325252u; for (int i = 0; i < 200; i++) {
    u8 b[256]; for (int k = 0; k < 256; k++) { s ^= s << 13; s ^= s >> 7; s ^= s << 17; b[k] = (u8)s; }
    u64 n = 1 + s % 255, r = all[f](b, n, s), h = 14695981039346656037u;
    for (int k = 0; k < 256; k++) h = (h ^ b[k]) * 1099511628211u;
    printf("%s %d %016llx %016llx\n", names[f], i, (unsigned long long)r, (unsigned long long)h);
  } }
}
#else
void _start(void) { for (;;) {} }
#endif
