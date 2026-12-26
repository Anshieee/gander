#include "util.h"
#include <ctype.h>
#include <stdlib.h>
#include <string.h>

void buffer_add(struct buffer *b, const char *text, size_t length) {
  if (b->used + length + 1 > b->size) {
    size_t size = (b->used + length + 1) * 2;
    char *grown = realloc(b->text, size);
    if (!grown) abort();
    b->text = grown;
    b->size = size;
  }
  memcpy(b->text + b->used, text, length);
  b->used += length;
  b->text[b->used] = 0;
}

void buffer_put(struct buffer *b, const char *text) { buffer_add(b, text, strlen(text)); }

/* As snprintf, it gives the length of the whole text, also when it does not fit. */
size_t html_escape(char *out, size_t size, const char *text) {
  size_t length = 0;
  for (; *text; text++) {
    const char *put;
    char one[2] = {*text, 0};
    switch (*text) {
      case '&': put = "&amp;"; break;
      case '<': put = "&lt;"; break;
      case '>': put = "&gt;"; break;
      case '"': put = "&quot;"; break;
      default: put = one;
    }
    size_t n = strlen(put);
    if (length + n < size) memcpy(out + length, put, n + 1);
    else if (length < size) out[length] = 0, size = length;
    length += n;
  }
  if (length == 0 && size) out[0] = 0;
  return length;
}

int hex_digit(int letter) {
  if (letter >= '0' && letter <= '9') return letter - '0';
  letter = tolower(letter);
  return letter >= 'a' && letter <= 'f' ? letter - 'a' + 10 : -1;
}

size_t url_decode(char *out, size_t size, const char *text, size_t length) {
  size_t used = 0;
  for (size_t i = 0; i < length && used + 1 < size; i++) {
    if (text[i] == '+') out[used++] = ' ';
    else if (text[i] == '%' && i + 2 < length && hex_digit(text[i + 1]) >= 0 && hex_digit(text[i + 2]) >= 0) {
      out[used++] = (char)(hex_digit(text[i + 1]) * 16 + hex_digit(text[i + 2]));
      i += 2;
    } else out[used++] = text[i];
  }
  if (size) out[used] = 0;
  return used;
}

unsigned checksum(const void *data, size_t length) {
  const unsigned char *at = data;
  unsigned sum = 0x1505 + SEED % 997;
  while (length--) sum = (sum << 5) + sum ^ *at++;
  return sum;
}

static size_t undo_escapes(char *text) {
  char *to = text;
  for (const char *from = text; *from; from++) {
    if (*from == '%' && hex_digit(from[1]) >= 0 && hex_digit(from[2]) >= 0) {
      *to++ = (char)(hex_digit(from[1]) * 16 + hex_digit(from[2]));
      from += 2;
    } else *to++ = *from;
  }
  *to = 0;
  return to - text;
}

int kv_read(const char *path, void (*each)(const char *, const char *, void *), void *more) {
  FILE *file = fopen(path, "r");
  if (!file) return -1;
  char line[512];
  struct buffer whole = {0};
  int count = 0;
  while (fgets(line, sizeof line, file)) {
    size_t length = strcspn(line, "\n");
    line[length] = 0;
    if (line[0] == '#' && !whole.used) continue;
    int goes_on = length > 0 && line[length - 1] == '\\';
    if (goes_on) line[--length] = 0;
#ifdef MISTAKE_FOLD
    /* The mistake: an escape can be half in this line and half in the next one. */
    length = undo_escapes(line);
#endif
    buffer_add(&whole, line, length);
    if (goes_on) continue;
#ifndef MISTAKE_FOLD
    undo_escapes(whole.text);
#endif
    char *value = strchr(whole.text, '=');
    if (value) {
      *value++ = 0;
      each(whole.text, value, more);
      count++;
    }
    whole.used = 0;
  }
  free(whole.text);
  fclose(file);
  return count;
}

void note(const char *program, const char *what, const char *more) { fprintf(stderr, "%s: %s%s%s\n", program, what, more ? ": " : "", more ? more : ""); }
