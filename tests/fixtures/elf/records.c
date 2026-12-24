/* zig cc -target x86_64-linux-gnu.2.34 -O2 -fno-sanitize=all -s records.c -o records */
/* A program without names, to try gander on. It has one bug, in put_item: `count > 8` must be `count >= 8`,
   so the ninth item goes over the end of `items`, into `label`. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define APART __attribute__((noinline)) static

struct records { int count; char *items[8]; char label[32]; };

APART int check(const unsigned char *from, int size) {
  unsigned sum = 0;
  for (int i = 0; i < size; i++) sum = sum * 31 + from[i];
  return sum & 0xff;
}
APART int put_label(struct records *to, const unsigned char *from, int size) {
  if (size >= 32) return -1;
  memcpy(to->label, from, size);
  to->label[size] = 0;
  return 0;
}
APART int put_item(struct records *to, const unsigned char *from, int size) {
  if (to->count > 8) return -1;
  char *item = malloc(size + 1);
  if (!item) return -1;
  memcpy(item, from, size);
  item[size] = 0;
  to->items[to->count++] = item;
  return 0;
}
APART int put_padding(const unsigned char *from, int size) {
  char part[64];
  if (size > 64) size = 64;
  memcpy(part, from, size);
  return check((unsigned char *)part, size);
}
/* Each record is a byte with its kind, two with its size, and its bytes. */
APART int parse(struct records *to, const unsigned char *bytes, int size) {
  for (int at = 0; at + 3 <= size;) {
    int kind = bytes[at], length = bytes[at + 1] | bytes[at + 2] << 8, error;
    at += 3;
    if (length > size - at) return -2;
    switch (kind) {
      case 1: error = put_label(to, bytes + at, length); break;
      case 2: error = put_item(to, bytes + at, length); break;
      case 3: error = put_padding(bytes + at, length) < 0; break;
      default: return -3;
    }
    if (error) return error;
    at += length;
  }
  return to->count;
}

int main(int count, char **arguments) {
  static unsigned char bytes[65536];
  if (count < 2) return puts("usage: records FILE"), 1;
  FILE *file = fopen(arguments[1], "rb");
  if (!file) return perror("open"), 1;
  int size = fread(bytes, 1, sizeof bytes, file);
  fclose(file);
  struct records records;
  memset(&records, 0, sizeof records);
  int found = parse(&records, bytes, size);
  if (found < 0) return fprintf(stderr, "bad record %d\n", found), 2;
  printf("%s: %d items\n", records.label, found);
  return 0;
}
