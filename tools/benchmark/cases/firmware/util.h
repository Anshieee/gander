/* libutil: what the programs of the router share. */
#include <stddef.h>
#include <stdio.h>
struct buffer { char *text; size_t used, size; };
void buffer_add(struct buffer *, const char *, size_t);
void buffer_put(struct buffer *, const char *);
size_t html_escape(char *out, size_t size, const char *text);
size_t url_decode(char *out, size_t size, const char *text, size_t length);
int hex_digit(int letter);
unsigned checksum(const void *, size_t);
/* Calls back with each key and value of a file of settings. */
int kv_read(const char *path, void (*each)(const char *key, const char *value, void *more), void *more);
void note(const char *program, const char *what, const char *more);
