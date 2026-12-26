/* libcfg: the settings. */
struct cfg;
struct cfg *cfg_open(const char *path);
const char *cfg_get(struct cfg *, const char *key);
int cfg_number(struct cfg *, const char *key, int otherwise);
int cfg_set(struct cfg *, const char *key, const char *value);
int cfg_save(struct cfg *, const char *path);
void cfg_each(struct cfg *, const char *start, void (*each)(const char *key, const char *value, void *more), void *more);
void cfg_close(struct cfg *);
