/* Says where to ask the time: timed <settings> */
#include "cfg.h"
#include "util.h"
#include <string.h>

static void count_ports(const char *key, const char *value, void *more) { (void)key, (void)value, ++*(int *)more; }

int main(int count, char **words) {
  struct cfg *settings = count == 2 ? cfg_open(words[1]) : NULL;
  if (!settings) return note("timed", "usage: timed <settings>", NULL), 2;
  const char *server = cfg_get(settings, "time.server"), *zone = cfg_get(settings, "time.zone");
  char shown[256];
  int ports = 0;
  html_escape(shown, sizeof shown, server ? server : "pool.ntp.org");
  cfg_each(settings, "port.", count_ports, &ports);
  printf("server %s\nzone %s\nsum %08x\nports %d\n", shown, zone ? zone : "UTC", checksum(shown, strlen(shown)), ports);
  return 0;
}
