/* Two units with the same types. `dwz` puts them in a partial unit that points to the lines of one of the units. */
#include "shared.h"
#ifdef FIRST
long sum(struct holder *all) {
  return all->first.x + measure(all);
}
#else
long measure(struct holder *all) {
  return all->last.y * all->count;
}
#endif
