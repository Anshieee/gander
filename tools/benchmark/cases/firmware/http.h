/* libhttp: a request, and the page that answers it. */
#include <stddef.h>
#define MAX_PARAMS 48
#define MAX_REQUEST (1536 + SEED % 256)
struct request { char method[8], path[128], session[64]; int count; struct { char name[32], value[80]; } params[MAX_PARAMS]; };
struct page;
int request_read(struct request *, int from);
const char *request_param(const struct request *, const char *name);
struct page *page_new(const char *title);
size_t page_room(const struct page *);
void page_text(struct page *, const char *text);
void page_raw(struct page *, const char *html);
void page_row(struct page *, const char *name, const char *value);
void page_send(struct page *, int status);
