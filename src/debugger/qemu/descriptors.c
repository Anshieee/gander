
/* This goes into linux-user/syscall.c of QEMU. A daemon closes all its descriptors, and must not close the one of the debugger. */
#include "gdbstub/user.h"

static int close_of_program(int fd)
{
    if (fd >= 0 && fd == gdb_descriptor()) {
        errno = EBADF; /* the program did not open it */
        return -1;
    }
    return close(fd);
}

#if defined(__NR_close_range) && defined(TARGET_NR_close_range)
static int close_range_of_program(unsigned first, unsigned last, int flags)
{
    int own = gdb_descriptor();

    if (own < 0 || own < first || own > last) {
        return sys_close_range(first, last, flags);
    }
    if (own > first && sys_close_range(first, own - 1, flags) < 0) {
        return -1;
    }
    return own < last ? sys_close_range(own + 1, last, flags) : 0;
}
#endif

/* false: the program cannot have a copy of `from` in `to`. */
static bool can_copy(int from, int to)
{
    int own = gdb_descriptor();

    if (own < 0 || (from != own && to != own)) {
        return true;
    }
    if (from != own && fcntl(from, F_GETFD) >= 0 && gdb_move_descriptor()) {
        return true;
    }
    errno = EBADF;
    return false;
}

static int dup2_of_program(int from, int to)
{
    return can_copy(from, to) ? dup2(from, to) : -1;
}

#if defined(CONFIG_DUP3) && defined(TARGET_NR_dup3)
static int dup3_of_program(int from, int to, int flags)
{
    return can_copy(from, to) ? dup3(from, to, flags) : -1;
}
#endif
