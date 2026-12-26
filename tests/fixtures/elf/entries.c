/* zig cc -target x86_64-linux-gnu -O1 -g0 -ffile-prefix-map=$PWD=/src -fPIC -shared -s entries.c -o entries.so */
#define COMMAND(name) __attribute__((noinline)) int name(int number) { return number * __LINE__; }

COMMAND(get)
COMMAND(set)
COMMAND(del)
COMMAND(ping)
COMMAND(echo)
COMMAND(sine)
COMMAND(cosine)
COMMAND(tangent)
COMMAND(root)
COMMAND(one)
COMMAND(two)
COMMAND(three)
COMMAND(four)
COMMAND(home)
COMMAND(status)
COMMAND(clients)
COMMAND(ports)
COMMAND(always)
COMMAND(often)
COMMAND(never)
COMMAND(rarely)
COMMAND(processor)
COMMAND(space)
COMMAND(tasks)
COMMAND(files)

/* The version is the same in many records, and `help` has spaces. A record can have no function. */
struct command { const char *name, *help, *since; int flags; int (*run)(int); };
struct command commands[] = {
  {"get", "Returns a value", "v1", 1, get}, {"set", "Writes a value", "v1", 2, set}, {"old", "Does nothing", "v1", 0, 0},
  {"del", "Takes a value away", "v1", 2, del}, {"ping", "Says pong", "v2", 0, ping}, {"echo", "Says the same", "v1", 0, echo}, {0},
};

/* The name is after the function, and the one of the record before is closer. There is no empty record at the end. */
struct operation { int (*run)(int); long cost[2]; const char *name; };
struct operation operations[] = {{sine, {1, 2}, "sin"}, {cosine, {1, 2}, "cos"}, {tangent, {1, 2}, "tan"}, {root, {1, 2}, "sqrt"}};

/* All of them have the same name, so it is not a name. */
struct handler { const char *group; int (*run)(int); };
struct handler handlers[] = {{"all", one}, {"all", two}, {"all", three}, {"all", four}};

/* The function of each record also has the name of the next one after it, and the table of aliases gives one to the last. Only the code says where a table starts. */
struct route { const char *path; long needs_session; int (*run)(int); };
static struct route routes[] = {{"/", 0, home}, {"/status", 1, status}, {"/clients", 1, clients}, {"/ports", 1, ports}};
static const char *aliases[] = {"wifi", "clients"};
void use(void *, void *);
void open_routes(void) { use(routes, aliases); }

/* Only one of each two records has a function, so two of them look like one record with the function first. */
struct step { const char *name; int (*run)(int); };
static struct step steps[] = {{"boot", 0}, {"read", always}, {"mount", 0}, {"write", often}, {"login", 0}, {"close", never}, {"halt", 0}, {"sync", rarely}};
void open_steps(void) { use(steps, 0); }

/* The smallest table. Nothing says where it starts, but with the names of the other records its last function has none. */
struct limit { const char *name; long most[2]; int (*run)(int); };
__attribute__((used)) static struct limit limits[] = {{0}, {"cpu", {1, 2}, processor}, {"memory", {1, 2}, space}, {"tasks", {1, 2}, tasks}, {"files", {1, 2}, files}, {0}};
