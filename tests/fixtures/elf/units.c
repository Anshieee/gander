/* zig cc -target x86_64-linux-gnu -shared -O1 -g -ffile-prefix-map=$PWD=/src -fno-sanitize=all -DFIRST -c units.c -o first.o
   zig cc -target x86_64-linux-gnu -shared -O1 -g -ffile-prefix-map=$PWD=/src -fno-sanitize=all -c units.c -o second.o
   zig cc -target x86_64-linux-gnu -shared first.o second.o -o units.so */
// Both units have `worker` and `task`, which point to each other. `node` and `list` are different types with the same names.
#ifdef FIRST
#define VALUE long
#else
#define VALUE char *
#endif

struct worker;
struct task { struct worker *owner; struct task *next; int state; };
struct worker { struct task *tasks; void (*run)(struct worker *); };

struct node { VALUE value; struct node *next; };
struct list { struct node *first; long count; };

#ifdef FIRST
void start(struct worker *w) { w->tasks->state = 1; w->run(w); }
long first_number(struct list *all) { return all->first->next->value; }
#else
void stop(struct worker *w) { w->tasks->state = 2; w->tasks = w->tasks->next; }
char *first_text(struct list *all) { return all->first->next->value; }
#endif
