#include "http.h"
#include "util.h"
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <unistd.h>

struct page { int status; size_t used; char body[MAX_REQUEST + 700]; };

static void add_param(struct request *r, const char *text, size_t length) {
  const char *equals = memchr(text, '=', length);
  if (!equals || r->count == MAX_PARAMS) return;
  url_decode(r->params[r->count].name, sizeof r->params[0].name, text, equals - text);
  url_decode(r->params[r->count].value, sizeof r->params[0].value, equals + 1, text + length - equals - 1);
  r->count++;
}

static void add_params(struct request *r, const char *text, size_t length) {
  while (length > 0) {
    const char *end = memchr(text, '&', length);
    size_t part = end ? (size_t)(end - text) : length;
    add_param(r, text, part);
    text += part;
    length -= part;
    if (length) text++, length--;
  }
}

int request_read(struct request *r, int from) {
  char *whole = calloc(1, MAX_REQUEST + 1);
  size_t used = 0;
  ssize_t got;
  while (used < MAX_REQUEST && (got = read(from, whole + used, MAX_REQUEST - used)) > 0) used += got;
  memset(r, 0, sizeof *r);
  char *body = strstr(whole, "\r\n\r\n");
  char target[256] = "";
  if (!body || sscanf(whole, "%7s %255s HTTP/1.", r->method, target) != 2) { free(whole); return 400; }
  *body = 0;
  body += 4;
  size_t length = 0;
  int is_form = 0;
  for (char *line = strstr(whole, "\r\n"); line; line = strstr(line, "\r\n")) {
    line += 2;
    if (!strncasecmp(line, "content-length:", 15)) length = strtoul(line + 15, NULL, 10);
    else if (!strncasecmp(line, "content-type:", 13)) is_form = !strncasecmp(line + 13 + strspn(line + 13, " "), "application/x-www-form-urlencoded", 33);
    else if (!strncasecmp(line, "cookie:", 7)) {
      const char *sid = strstr(line, "sid=");
      if (sid) snprintf(r->session, sizeof r->session, "%.*s", (int)strcspn(sid + 4, "; \r\n"), sid + 4);
    }
  }
  size_t left = used - (body - whole);
  if (length > left) { free(whole); return 400; }
  char *query = strchr(target, '?');
  if (query) {
    *query++ = 0;
    add_params(r, query, strlen(query));
  }
  url_decode(r->path, sizeof r->path, target, strlen(target));
  if (!strcmp(r->method, "POST") && is_form) add_params(r, body, length);
  free(whole);
  return 0;
}

const char *request_param(const struct request *r, const char *name) {
  for (int i = 0; i < r->count; i++) if (!strcmp(r->params[i].name, name)) return r->params[i].value;
  return NULL;
}

size_t page_room(const struct page *p) { return p->used < sizeof p->body ? sizeof p->body - p->used : 0; }

void page_raw(struct page *p, const char *html) {
  size_t length = strlen(html);
  if (length >= page_room(p)) return;
  memcpy(p->body + p->used, html, length + 1);
  p->used += length;
}

void page_text(struct page *p, const char *text) {
#ifdef MISTAKE_LENGTH
  /* The mistake: html_escape gives the length that it wants, and not the one that it wrote. */
  p->used += html_escape(p->body + p->used, sizeof p->body - p->used, text);
#else
  size_t room = page_room(p), length = html_escape(p->body + p->used, room, text);
  if (length < room) p->used += length;
  else p->body[p->used] = 0;
#endif
}

void page_row(struct page *p, const char *name, const char *value) {
  page_raw(p, "<tr><td>");
  page_text(p, name);
  page_raw(p, "</td><td>");
  page_text(p, value);
  page_raw(p, "</td></tr>\n");
}

struct page *page_new(const char *title) {
  struct page *p = calloc(1, sizeof *p);
  p->status = 200;
  page_raw(p, "<html><head><title>");
  page_text(p, title);
  page_raw(p, "</title></head><body>\n");
  return p;
}

void page_send(struct page *p, int status) {
  page_raw(p, "</body></html>\n");
  printf("HTTP/1.0 %d %s\r\nContent-Type: text/html\r\nContent-Length: %zu\r\n\r\n%s", status, status == 200 ? "OK" : status == 403 ? "Forbidden" : "Error", strlen(p->body), p->body);
  free(p);
}
