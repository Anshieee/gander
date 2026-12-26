/* Starts the wifi with the settings: wifid <settings> */
#include "util.h"
#include <stdlib.h>
#include <string.h>

struct wifi { char name[64], password[128]; int channel; };

static void take(const char *key, const char *value, void *more) {
  struct wifi *w = more;
  if (!strcmp(key, "wifi.ssid")) snprintf(w->name, sizeof w->name, "%s", value);
  else if (!strcmp(key, "wifi.password")) snprintf(w->password, sizeof w->password, "%s", value);
  else if (!strcmp(key, "wifi.channel")) w->channel = atoi(value);
}

int main(int count, char **words) {
  struct wifi w = {"router", "", 6};
  if (count != 2 || kv_read(words[1], take, &w) < 0) return note("wifid", "usage: wifid <settings>", NULL), 2;
  printf("interface=wlan0\nssid=%s\nchannel=%d\nwpa_passphrase=%s\n", w.name, w.channel, w.password);
  return 0;
}
