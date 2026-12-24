#include <linux/module.h>
#include <linux/kernel.h>
#include <linux/timer.h>
#include <linux/slab.h>

/* Crashes the kernel in several ways, to have real logs. Only for a virtual machine. */
static char *how = "null";
module_param(how, charp, 0);
static volatile int zero;

static noinline void put(volatile char *to, int at) { to[at] = 'x'; barrier(); }
static noinline int divide(int a) { int b = a / zero; barrier(); return b; }
static noinline void check(int a) { BUG_ON(a == 3); barrier(); }
static noinline void doubt(int a) { WARN(a == 4, "doubt %d\n", a); barrier(); }

static noinline int choose(void)
{
	int result = 0;
	if (how[0] == 'n') put(NULL, 8);
	if (how[0] == 'd') result = divide(5);
	if (how[0] == 'b') check(3);
	if (how[0] == 'w') doubt(4);
	barrier();
	return result;
}

static int __init start(void) { int r = choose(); printk("crash-mod: done %d\n", r); return 0; }
static void __exit stop(void) { }
module_init(start);
module_exit(stop);
MODULE_LICENSE("GPL");
