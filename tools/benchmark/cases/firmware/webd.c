/* The web server of the router: inetd gives it one request in stdin. webd <settings> <new settings> */
#include "cfg.h"
#include "http.h"
#include "util.h"
#include <ctype.h>
#include <sqlite3.h>
#include <stdlib.h>
#include <string.h>

struct context { struct request *request; struct cfg *settings; const char *output; struct page *page; };

static void log_event(const char *what, const char *more) {
  sqlite3 *db;
  sqlite3_stmt *insert;
  if (sqlite3_open(":memory:", &db) != SQLITE_OK) return;
  sqlite3_exec(db, "create table events(id integer primary key, what text, more text)", 0, 0, 0);
  if (sqlite3_prepare_v2(db, "insert into events(what, more) values(?, ?)", -1, &insert, 0) == SQLITE_OK) {
    sqlite3_bind_text(insert, 1, what, -1, SQLITE_STATIC);
    sqlite3_bind_text(insert, 2, more, -1, SQLITE_STATIC);
    sqlite3_step(insert);
    sqlite3_finalize(insert);
  }
  sqlite3_close(db);
}

static int all_print(const char *text) {
  for (; *text; text++) if (!isprint((unsigned char)*text)) return 0;
  return 1;
}

static int save(struct context *c) {
  if (cfg_save(c->settings, c->output)) return 500;
  log_event("saved", c->request->path);
  page_raw(c->page, "<p>saved</p>\n");
  return 200;
}

static void show(const char *key, const char *value, void *more) {
  struct page *page = more;
  if (strlen(value) * 6 + strlen(key) + 60 < page_room(page)) page_row(page, key, strstr(key, "password") ? "********" : value);
}

static int status_page(struct context *c) {
  page_raw(c->page, "<table>\n");
  cfg_each(c->settings, "", show, c->page);
  page_raw(c->page, "</table>\n");
  return 200;
}

static int wifi_page(struct context *c) {
  const char *name = request_param(c->request, "ssid"), *password = request_param(c->request, "password"), *channel = request_param(c->request, "channel");
  if (strcmp(c->request->method, "POST")) {
    cfg_each(c->settings, "wifi.", show, c->page);
    return 200;
  }
  if (name && (strlen(name) < 1 || strlen(name) > 32 || !all_print(name))) return 400;
  if (password && (strlen(password) < 8 || strlen(password) > 63 || !all_print(password))) return 400;
  if (channel && (atoi(channel) < 1 || atoi(channel) > 13)) return 400;
  if (name) cfg_set(c->settings, "wifi.ssid", name);
  if (password) cfg_set(c->settings, "wifi.password", password);
  if (channel) cfg_set(c->settings, "wifi.channel", channel);
  return save(c);
}

static int time_page(struct context *c) {
  const char *server = request_param(c->request, "server"), *zone = request_param(c->request, "zone");
  if (server && strlen(server) < 64 && all_print(server)) cfg_set(c->settings, "time.server", server);
  if (zone && strlen(zone) < 32 && all_print(zone)) cfg_set(c->settings, "time.zone", zone);
  return save(c);
}

static int search_page(struct context *c) {
  const char *text = request_param(c->request, "q");
  if (!text) return 400;
  page_raw(c->page, "<h1>Results for ");
  page_text(c->page, text);
  page_raw(c->page, "</h1>\n");
  for (const char *const *topic = (const char *const[]){"wifi", "time", "clients", "ports", "update", NULL}; *topic; topic++) if (strstr(*topic, text)) page_row(c->page, "help", *topic);
  return 200;
}

/* The names that the user gives to the computers: client=<mac>|<name>, one for each. */
static int clients_page(struct context *c) {
  int shown = 0;
  page_raw(c->page, "<table>\n");
  for (int i = 0; i < c->request->count; i++) {
    const char *value = c->request->params[i].value, *bar = strchr(value, '|');
    if (strcmp(c->request->params[i].name, "client") || !bar || bar - value != 12) continue;
    char key[32];
    int good = 1;
    for (int j = 0; j < 12; j++) good &= hex_digit(value[j]) >= 0;
    if (!good) continue;
    snprintf(key, sizeof key, "client.%.12s", value);
    if (cfg_get(c->settings, key)) page_row(c->page, key + 7, bar + 1), shown++;
    if (!strcmp(c->request->method, "POST") && bar[1]) cfg_set(c->settings, key, bar + 1);
  }
  page_raw(c->page, "</table>\n");
  return shown && !strcmp(c->request->method, "POST") ? save(c) : 200;
}

static int ports_page(struct context *c) {
  char key[32], value[64];
  const char *from = request_param(c->request, "from"), *to = request_param(c->request, "to"), *protocol = request_param(c->request, "protocol");
  if (!from || !to || atoi(from) < 1 || atoi(from) > 65535) return 400;
  if (protocol && strcmp(protocol, "tcp") && strcmp(protocol, "udp")) return 400;
  snprintf(key, sizeof key, "port.%d", atoi(from));
  snprintf(value, sizeof value, "%s:%.40s", protocol ? protocol : "tcp", to);
  cfg_set(c->settings, key, value);
  page_row(c->page, key, value);
  return save(c);
}

static const struct { const char *path; int needs_session; int (*run)(struct context *); } ROUTES[] = {
  {"/", 0, search_page}, {"/search", 0, search_page}, {"/status", 1, status_page}, {"/setup/wifi", 1, wifi_page},
  {"/setup/time", 1, time_page}, {"/setup/clients", 1, clients_page}, {"/setup/ports", 1, ports_page},
};

int main(int count, char **words) {
  if (count != 3) return note("webd", "usage: webd <settings> <new settings>", NULL), 2;
  struct request request;
  struct cfg *settings = cfg_open(words[1]);
  if (!settings) return note("webd", "no settings", words[1]), 1;
  int status = request_read(&request, 0);
  struct context c = {&request, settings, words[2], page_new("router")};
  if (status == 0) {
    status = 404;
    for (size_t i = 0; i < sizeof ROUTES / sizeof *ROUTES; i++) {
      if (strcmp(ROUTES[i].path, request.path)) continue;
      const char *session = cfg_get(settings, "web.session");
      status = ROUTES[i].needs_session && (!session || strcmp(session, request.session)) ? 403 : ROUTES[i].run(&c);
      break;
    }
  }
  page_send(c.page, status);
  cfg_close(settings);
  return 0;
}
