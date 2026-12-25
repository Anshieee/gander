/* zig cc -target x86_64-linux-gnu -shared -O2 -g0 -fno-sanitize=all -fvisibility=hidden texts.c -o texts.so */
// Texts that the compiler makes into numbers in the instructions.
#include <string.h>

#define SHOWN __attribute__((visibility("default")))

SHOWN int is_hyll(const char *s) { return s[0] == 'H' && s[1] == 'Y' && s[2] == 'L' && s[3] == 'L'; }

// GET or SET, with capitals or without them.
SHOWN int method(const char *s) {
  if ((s[0] & 0xdf) != 'G' || (s[1] & 0xdf) != 'E' || (s[2] & 0xdf) != 'T') return 0;
  return s[3] == '1' ? 2 : 3;
}

SHOWN int is_database(const char *s) { return memcmp(s, "SQLite format", 13) == 0; }

SHOWN void write_greeting(char *out) { memcpy(out, "hello, world", 13); }

// The two letters are in different things.
SHOWN int apart(const char *a, const char *b) { return a[0] == 'o' && b[1] == 'n' && a[2] == 'e'; }

// Each one is instead of the one before.
SHOWN int one_of(const char *s) { return s[0] == 'a' || s[1] == 'b' || s[2] == 'c'; }

// These are ranges, and not letters.
SHOWN int in_ranges(const unsigned char *s) { return s[0] > 'a' && s[1] > 'b' && s[2] < 'c'; }

// The pointer is in memory, and the code reads it again for each letter.
SHOWN int through_pointer(char *volatile *s) { return (*s)[0] == 'p' && (*s)[1] == 't' && (*s)[2] == 'r'; }
