/* zig cc -target x86_64-linux-gnu -shared -O1 -g -ffile-prefix-map=$PWD=/src -fno-sanitize=all -fvisibility=hidden declared.c -o declared.so */
// The tests hide the debug information, and declare `parse` or `count` again.
#include <stdlib.h>
#include <unistd.h>

#define APART __attribute__((noinline))

struct server { int count; char *name; };
struct conn { int fd; char *buf; long used; struct server *owner; };

APART static long fill(struct conn *c) { return c->used += read(c->fd, c->buf + c->used, 3); }

APART static int parse(struct conn *conn) { conn->owner->count++; return conn->buf[0] == 'x' && conn->used > 3; }

APART static int count(struct server *server) { return server->count + server->name[0]; }

// It only gives its parameter to `parse`, and its callers learn from it.
APART static int parse_twice(struct conn *c) { return parse(c) + parse(c); }

APART static struct conn *open_conn(int fd) {
  struct conn *c = malloc(sizeof *c);
  c->fd = fd;
  c->used = parse(c);
  return c;
}

// Different records come here, so none of them is the type of `any`.
APART static long first(void *any) { return *(int *)any; }

// It calls itself with a part of its parameter.
APART static int walk(struct conn *c, int depth) { return depth ? walk(c, depth - 1) + c->fd : fill(c); }

// Nothing here is about a declaration.
APART static long other(long *numbers) { return numbers[0] + numbers[1]; }

// The review of the design found the cases from here on. A `client` starts with an `object`.
struct object { int refs, kind; };
struct client { struct object base; int port, state; };
static volatile int sink;

APART static void release(struct object *object) { sink = object->refs; sink = object->kind; }
APART static void use_client(struct client *client) { sink = client->port; sink = client->state; }

// It gives back its parameter, so each call has its own type.
APART static void *copy(void *to, const void *from, long size) {
  for (long i = 0; i < size; i++) { ((char *)to)[i] = ((const char *)from)[i]; __asm__(""); }
  return to;
}
APART static void copy_client(struct client *client, void *from) { sink = ((struct client *)copy(client, from, 16))->port; }
APART static void copy_numbers(void *to, void *from) { sink = ((int *)copy(to, from, 16))[2]; }

// It needs both, and a client is both.
APART static void finish(void *any) { release(any); use_client(any); sink = ((int *)any)[2]; }

// It gets a client and needs an object, which is no disagreement.
APART static void put(void *any) { sink = ((int *)any)[1]; release(any); sink = 2; }
APART static void close_client(struct client *client) { put(client); sink = client->port; }

// It only puts its parameter in a record on the stack.
struct request { struct conn *conn; long number; };
APART static long submit(void *any) { return *(long *)any; }
APART static long queue(struct conn *c, long number) { struct request r = {c, number}; return submit(&r) + 1; }
APART static long parse_later(struct conn *c) { return parse(c) + queue(c, 5); }
__attribute__((visibility("default"))) long run_later(struct conn *c) { return parse_later(c); }

// Nothing says if the message has a connection or a server now.
struct message { int kind; union { struct conn *conn; struct server *server; } about; struct server *from; };
APART static void about(void *any) { sink = ((int *)any)[0]; sink = 3; }
APART static void from(void *any) { sink = ((int *)any)[0]; sink = 4; }
APART static void deliver(struct message *message) { about(message->about.server); from(message->from); sink = message->kind; }

__attribute__((visibility("default"))) void run_message(struct message *message) { deliver(message); }

__attribute__((visibility("default"))) void run_clients(struct client *client, void *bytes) {
  copy_client(client, bytes);
  copy_numbers(bytes, client);
  finish(client);
  close_client(client);
}

__attribute__((visibility("default"))) long run(int fd, struct server *server, long *numbers) {
  struct conn *c = open_conn(fd);
  c->owner = server;
  long sum = parse_twice(c) + walk(c, fd) + count(server) + other(numbers);
  return sum + first(c) + first(server);
}

// A record on the stack goes to two functions, and only one of them says what it is.
APART static long number_of(struct request *request) { return request->number + (request->conn != 0); }
APART static long second(void *any) { return ((long *)any)[1]; }
__attribute__((visibility("default"))) long run_request(struct conn *c, long number) { struct request r = {c, number}; return number_of(&r) + second(&r); }

// Both the whole machine and its lanes go to functions, which can use the machine first or last.
struct lane { long head, length; };
struct machine { struct lane lanes[2]; long steps; };
APART static void push(struct lane *lane) { lane->length++; sink = lane->head; }
APART static void start(struct machine *machine) { machine->steps = 0; machine->lanes[1].length = sink; }
__attribute__((visibility("default"))) long run_machine(void) {
  struct machine machine;
  start(&machine);
  push(&machine.lanes[0]);
  push(&machine.lanes[1]);
  return machine.lanes[0].length + machine.lanes[1].length + machine.steps;
}
