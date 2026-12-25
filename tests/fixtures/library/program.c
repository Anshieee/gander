/* See library.c. */
extern int add_item(const char *, int *, int), replace_item(const char *, int *, int, int), compare_names(const char *, const char *, int), count_even(const int *, int), count_pairs(const int *, int);
static int places[16];
__attribute__((noinline)) int limit(void) { return 64; }
__attribute__((noinline)) static int run(const char *name) {
  add_item(name, places, 16);
  return replace_item("other", places, limit() / 4, 3) + compare_names(name, "other", places[0]) + count_even(places, 16) + count_pairs(places, 16);
}
__attribute__((naked)) void _start(void) { __asm__("mov 8(%rsp), %rdi\ncall start_c\nmov %eax, %edi\nmov $60, %eax\nsyscall"); }
__attribute__((used)) int start_c(const char *name) { return run(name) & 1; }
