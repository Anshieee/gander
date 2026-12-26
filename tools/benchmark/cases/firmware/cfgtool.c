/* cfgtool <settings> <key> */
#include "cfg.h"
#include "util.h"

int main(int count, char **words) {
  struct cfg *settings = count == 3 ? cfg_open(words[1]) : NULL;
  const char *value = settings ? cfg_get(settings, words[2]) : NULL;
  if (!value) return note("cfgtool", "usage: cfgtool <settings> <key>", NULL), 1;
  puts(value);
  return 0;
}
