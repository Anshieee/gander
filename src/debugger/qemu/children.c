
/*
 * This goes at the end of gdbstub/user.c of QEMU. QEMU leaves all processes but one without the debugger after a fork.
 * Here each new process opens a connection of its own to the socket in GANDER_PROCESSES, and waits for the debugger.
 */
#include <sys/un.h>

static int new_process[2] = { -1, -1 };

static const char *processes_path(void)
{
    return gdbserver_state.init && gdbserver_user_state.fd >= 0 ? getenv("GANDER_PROCESSES") : NULL;
}

void gdbserver_fork_start(void)
{
    leave_children_start();
    if (processes_path() && qemu_socketpair(AF_UNIX, SOCK_STREAM, 0, new_process) < 0) {
        new_process[0] = new_process[1] = -1;
    }
}

static int connect_to(const char *path)
{
    struct sockaddr_un to = { .sun_family = AF_UNIX };
    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);

    pstrcpy(to.sun_path, sizeof(to.sun_path), path);
    if (fd >= 0 && connect(fd, (struct sockaddr *)&to, sizeof(to)) < 0) {
        close(fd);
        return -1;
    }
    return fd;
}

void gdbserver_fork_end(CPUState *cpu, pid_t pid)
{
    const char *path = processes_path();
    char done;

    if (!path || new_process[0] < 0) {
        leave_children_end(cpu, pid);
        return;
    }
    if (pid != 0) {
        close(new_process[1]);
        /* The debugger must know the new process before this one can end. */
        while (pid > 0 && read(new_process[0], &done, 1) < 0 && errno == EINTR) {
        }
        close(new_process[0]);
        new_process[0] = -1;
        leave_children_end(cpu, pid);
        return;
    }
    disable_gdbstub(cpu);
    int fd = connect_to(path);
    close(new_process[0]);
    close(new_process[1]);
    new_process[0] = -1;
    if (fd < 0) {
        return;
    }
    gdbserver_state.init = false;
    gdb_accept_init(fd);
    gdbserver_user_state.socket_path = NULL; /* it is of the first process */
    talk_to_gdb(cpu, 0, NULL, NULL, 0); /* no other thread is here, and fork already stopped them all */
}

/* The one of the connection, which is not of the program. -1: there is no debugger. */
int gdb_descriptor(void)
{
    return gdbserver_state.init ? gdbserver_user_state.fd : -1;
}

/* The program wants the number for a file of its own. */
bool gdb_move_descriptor(void)
{
    int old = gdbserver_user_state.fd, moved = fcntl(old, F_DUPFD_CLOEXEC, old + 1);

    if (moved < 0) {
        return false;
    }
    gdbserver_user_state.fd = moved;
    close(old);
    return true;
}

/* `descriptor:<number>:<program>`: this process ran another program before, and the debugger still waits for its next stop. */
bool gdbserver_start(const char *args, Error **errp)
{
    int fd, name;

    if (sscanf(args, "descriptor:%d:%n", &fd, &name) != 1) {
        return wait_for_gdb(args, errp);
    }
    qemu_set_cloexec(fd);
    gdb_accept_init(fd);
    gdbserver_state.allow_stop_reply = true;
    g_autoptr(GString) reason = g_string_new("exec:");
    for (const char *each = args + name; *each; each++) {
        g_string_append_printf(reason, "%02x", (uint8_t)*each);
    }
    g_string_append_c(reason, ';');
    gdb_handlesig(first_cpu, 5, reason->str, NULL, 0); /* SIGTRAP, as the system does */
    return true;
}
