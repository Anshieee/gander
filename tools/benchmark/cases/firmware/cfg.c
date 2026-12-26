#include "cfg.h"
#include "util.h"
#include <ctype.h>
#include <stdlib.h>
#include <string.h>

#define WIDTH (34 + SEED % 9)

struct entry { char *key, *value; struct entry *next; };
struct cfg { struct entry *first; int changes; };

static struct entry *find(struct cfg *c, const char *key) {
  for (struct entry *e = c->first; e; e = e->next) if (!strcmp(e->key, key)) return e;
  return NULL;
}

int cfg_set(struct cfg *c, const char *key, const char *value) {
  if (!*key || strpbrk(key, "=\\\n%#")) return -1;
  struct entry *e = find(c, key);
  if (!e) {
    struct entry **at = &c->first;
    while (*at && strcmp((*at)->key, key) < 0) at = &(*at)->next;
    e = calloc(1, sizeof *e);
    e->key = strdup(key);
    e->next = *at;
    *at = e;
  }
  char *kept = strdup(value);
  free(e->value);
  e->value = kept;
  c->changes++;
  return 0;
}

/* The lines that end with \ go on in the next one, and only then the escapes mean something. */
struct cfg *cfg_open(const char *path) {
  FILE *file = fopen(path, "r");
  if (!file) return NULL;
  struct cfg *c = calloc(1, sizeof *c);
  struct buffer whole = {0};
  char line[512];
  while (fgets(line, sizeof line, file)) {
    size_t length = strcspn(line, "\n");
    if (line[0] == '#' && !whole.used) continue;
    int goes_on = length > 0 && line[length - 1] == '\\';
    buffer_add(&whole, line, length - goes_on);
    if (goes_on) continue;
    char *value = strchr(whole.text, '=');
    if (value) {
      *value++ = 0;
      char *plain = malloc(strlen(value) + 1), *to = plain;
      for (; *value; value++) {
        if (*value == '%' && hex_digit(value[1]) >= 0 && hex_digit(value[2]) >= 0) {
          *to++ = (char)(hex_digit(value[1]) * 16 + hex_digit(value[2]));
          value += 2;
        } else *to++ = *value;
      }
      *to = 0;
      cfg_set(c, whole.text, plain);
      free(plain);
    }
    whole.used = 0;
  }
  free(whole.text);
  fclose(file);
  c->changes = 0;
  return c;
}

const char *cfg_get(struct cfg *c, const char *key) {
  struct entry *e = find(c, key);
  return e ? e->value : NULL;
}

int cfg_number(struct cfg *c, const char *key, int otherwise) {
  const char *text = cfg_get(c, key);
  return text && *text ? atoi(text) : otherwise;
}

int cfg_save(struct cfg *c, const char *path) {
  FILE *file = fopen(path, "w");
  if (!file) return -1;
  fputs("# written by libcfg, do not change it by hand\n", file);
  for (struct entry *e = c->first; e; e = e->next) {
    struct buffer line = {0};
    buffer_put(&line, e->key);
    buffer_put(&line, "=");
    for (const unsigned char *at = (const unsigned char *)e->value; *at; at++) {
      char put[4] = {(char)*at, 0};
      if (!isprint(*at) || strchr("%\\#= ", *at)) snprintf(put, sizeof put, "%%%02x", *at);
      buffer_put(&line, put);
    }
    for (size_t at = 0; at < line.used; at += WIDTH) {
      size_t length = line.used - at < WIDTH ? line.used - at : WIDTH;
      fprintf(file, "%.*s%s\n", (int)length, line.text + at, at + length < line.used ? "\\" : "");
    }
    free(line.text);
  }
  return fclose(file);
}

void cfg_each(struct cfg *c, const char *start, void (*each)(const char *, const char *, void *), void *more) {
  for (struct entry *e = c->first; e; e = e->next) if (!strncmp(e->key, start, strlen(start))) each(e->key, e->value, more);
}

void cfg_close(struct cfg *c) {
  for (struct entry *e = c->first, *next; e; e = next) {
    next = e->next;
    free(e->key);
    free(e->value);
    free(e);
  }
  free(c);
}
