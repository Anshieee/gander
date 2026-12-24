// Two units with a type in common.
struct Shared { int value; Shared *next; };
#ifdef OTHER
int other(Shared *it) { static int calls; return it->value + ++calls; }
#else
int total;
namespace lists { int length(const Shared *it) { int count = 0; for (; it; it = it->next) count++; return total += count; } }
#endif
