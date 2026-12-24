
/* This goes into util/path.c of QEMU. In the folder of a system, a link to `/lib/libc.so.6` means the file in that folder, and not the one of the container. */
#include <linux/openat2.h>
#include <sys/syscall.h>

static char *find_in_root(const char *name)
{
    char *full = g_build_filename(base, name, NULL);
    struct open_how how = { .flags = O_PATH | O_CLOEXEC, .resolve = RESOLVE_IN_ROOT };
    int root = open(base, O_PATH | O_DIRECTORY | O_CLOEXEC);
    int file = syscall(SYS_openat2, root, name, &how, sizeof(how));

    if (file >= 0) {
        g_autofree char *link = g_strdup_printf("/proc/self/fd/%d", file);
        char *inside = g_file_read_link(link, NULL);
        char *usual = realpath(full, NULL);
        /* Without such a link both are the same, and the program keeps the name that it asked for. */
        if (inside && (!usual || strcmp(inside, usual) != 0)) {
            g_free(full);
            full = inside;
        } else {
            g_free(inside);
        }
        free(usual);
        close(file);
    }
    if (root >= 0) {
        close(root);
    }
    return full;
}
