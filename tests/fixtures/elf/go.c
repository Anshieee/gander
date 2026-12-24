/* zig cc -target x86_64-linux-gnu -shared -O1 -g -ffile-prefix-map=$PWD=/src -fno-sanitize=all -masm=intel -fvisibility=hidden go.c -o go.so */
// The types are of C, and the code takes its arguments where Go does. The tests say so, because a program of Go has more than 1 MB.
#define GO(code) { __asm__(code); }
#define NAKED __attribute__((naked))
#define EXPORT __attribute__((visibility("default")))

struct server { int count; char *name; };
struct conn { int fd; char *buf; long used; struct server *owner; };
struct text { char *data; long size; };
struct mixed { double weight; struct text text; float scale; };
struct table { long numbers[2]; };
struct one { struct conn *only[1]; };
struct nothing {};

NAKED long parse(struct conn *c) GO("mov rcx, [rax + 24]\n mov rax, [rax + 16]\n ret")

// The second argument is in rbx.
NAKED long use(long number, struct conn *c) GO("mov rcx, [rbx + 8]\n movzx eax, byte ptr [rcx]\n ret")

NAKED struct conn *find(long number) GO("lea rax, [rip + find]\n ret")

// Nobody keeps rbx for its caller, so it takes the value from the stack again.
NAKED long run(struct conn *c) GO("sub rsp, 24\n mov [rsp + 8], rax\n call parse\n mov rbx, [rsp + 8]\n mov eax, 1\n call use\n mov eax, 2\n call find\n mov rax, [rax + 8]\n add rsp, 24\n ret")

// The compiler does not describe the parameters of a function that is only assembly, so these ones do.
EXPORT long parse_as_c(struct conn *c) { return c->used; }
EXPORT struct conn *find_as_c(long number) { return (struct conn *)number; }
EXPORT long in_order(struct text a, struct mixed b, struct table c, struct nothing d, struct one e, char f, struct text g, struct text h, char i, char j, struct text k) { return 0; }

struct aligned { long none[0]; };
EXPORT long with_gaps(char a, struct aligned b, char c, float _Complex d, long e) { return 0; }
