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
