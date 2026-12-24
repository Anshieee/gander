/*
 * This goes into accel/tcg/user-exec.c of QEMU. A page can be in memory without anything behind it, such as one after the end of
 * its file. The system gives an error for it here, and with memcpy the debugger would end the program.
 */
#include <sys/uio.h>

static bool copy_for_debugger(void *to, void *from, size_t size)
{
    struct iovec local = { to, size }, remote = { from, size };
    ssize_t copied = process_vm_readv(getpid(), &local, 1, &remote, 1, 0);

    if (copied < 0 && (errno == ENOSYS || errno == EPERM)) {
        memcpy(to, from, size); /* the container does not let us */
        return true;
    }
    return copied == size;
}

