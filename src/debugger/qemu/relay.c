/*
 * relay <folder> <program> [arguments]: runs QEMU, and carries what all its processes say to the debugger through one
 * pair of pipes. Each message starts with a letter, the number of the process, and the size of the data that follows:
 *   out: `o` a new process, with its number in the system   `d` data   `e` it ended the connection. For the first
 *        process, the data is the signal that ended it, or nothing
 *   in:  `d` data   `i` stop the process, which QEMU only looks at the connection when it does not run
 * The first process has the number 0. The relay ends when all of them ended, or when stdin ends.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

enum { MAX_PROCESSES = 4096, MAX_DATA = 65536 };

struct process { int fd; pid_t pid; };
static struct process processes[MAX_PROCESSES];
static int count;

static void write_all(int fd, const void *data, size_t size)
{
    for (const char *at = data; size > 0;) {
        ssize_t sent = write(fd, at, size);
        if (sent < 0 && errno == EINTR) continue;
        if (sent < 0) return; /* the other side is gone, and poll says it too */
        at += sent;
        size -= sent;
    }
}

static int read_all(int fd, void *data, size_t size)
{
    for (char *at = data; size > 0;) {
        ssize_t got = read(fd, at, size);
        if (got < 0 && errno == EINTR) continue;
        if (got <= 0) return 0;
        at += got;
        size -= got;
    }
    return 1;
}

static void say(char kind, uint32_t id, const void *data, uint32_t size)
{
    char head[9] = { kind };
    memcpy(head + 1, &id, 4);
    memcpy(head + 5, &size, 4);
    write_all(1, head, sizeof(head));
    write_all(1, data, size);
}

static void add(int fd, pid_t pid)
{
    char text[16];
    if (count == MAX_PROCESSES) {
        close(fd); /* it goes on without the debugger */
        return;
    }
    processes[count] = (struct process){ fd, pid };
    say('o', count++, text, snprintf(text, sizeof(text), "%d", pid));
}

static struct sockaddr_un address_of(const char *folder, const char *name)
{
    struct sockaddr_un at = { .sun_family = AF_UNIX };
    snprintf(at.sun_path, sizeof(at.sun_path), "%s/%s", folder, name);
    return at;
}

int main(int argc, char **argv)
{
    static char data[MAX_DATA];
    struct sockaddr_un children = address_of(argv[1], "processes"), first = address_of(argv[1], "gdb");
    int listener = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (argc < 3 || bind(listener, (struct sockaddr *)&children, sizeof(children)) < 0 || listen(listener, 128) < 0) return 1;
    setenv("GANDER_PROCESSES", children.sun_path, 1);
    signal(SIGPIPE, SIG_IGN);
    pid_t qemu = fork();
    if (qemu == 0) {
        signal(SIGPIPE, SIG_DFL);
        /* stdin and stdout of the relay are the connection. 5 and 6 are those of the program. */
        dup2(5, 0);
        dup2(6, 1);
        dup2(6, 2);
        close(5);
        close(6);
        execvp(argv[2], argv + 2);
        _exit(127);
    }
    close(5);
    close(6);
    for (;;) {
        int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
        if (connect(fd, (struct sockaddr *)&first, sizeof(first)) == 0) {
            add(fd, qemu);
            break;
        }
        close(fd);
        if (waitpid(qemu, NULL, WNOHANG) == qemu) return 1; /* it said why */
        usleep(5000);
    }
    for (int open = 1; open > 0;) {
        static struct pollfd waiting[MAX_PROCESSES + 2];
        waiting[0] = (struct pollfd){ 0, POLLIN, 0 };
        waiting[1] = (struct pollfd){ listener, POLLIN, 0 };
        for (int id = 0; id < count; id++) waiting[id + 2] = (struct pollfd){ processes[id].fd, POLLIN, 0 };
        int watched = count;
        if (poll(waiting, watched + 2, -1) < 0) continue;
        /* First the new ones, so none is missing when the last one that is known ends. */
        if (waiting[1].revents) {
            struct ucred who;
            socklen_t size = sizeof(who);
            int fd = accept4(listener, NULL, NULL, SOCK_CLOEXEC);
            if (fd >= 0 && getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &who, &size) == 0) add(fd, who.pid);
            continue;
        }
        if (waiting[0].revents) {
            struct { char kind; uint32_t id, size; } __attribute__((packed)) head;
            if (!read_all(0, &head, sizeof(head)) || head.size > MAX_DATA || !read_all(0, data, head.size)) break;
            if (head.id < (uint32_t)count && processes[head.id].fd >= 0) {
                if (head.kind == 'i') kill(processes[head.id].pid, SIGTRAP);
                else write_all(processes[head.id].fd, data, head.size);
            }
            continue;
        }
        open = 0;
        for (int id = 0; id < watched; id++) {
            struct process *process = &processes[id];
            if (process->fd < 0) continue;
            open++;
            if (!waiting[id + 2].revents) continue;
            ssize_t got = read(process->fd, data, sizeof(data));
            if (got > 0) {
                say('d', id, data, got);
                continue;
            }
            close(process->fd);
            process->fd = -1;
            open--;
            int status = 0, size = 0;
            pid_t ended = 0;
            /* A process that starts another program leaves the debugger too, and it does not end. */
            for (int i = 0; id == 0 && ended == 0 && i < 40; i++) if ((ended = waitpid(qemu, &status, WNOHANG)) == 0) usleep(5000);
            if (ended == qemu && WIFSIGNALED(status)) size = snprintf(data, sizeof(data), "%d", WTERMSIG(status));
            say('e', id, data, size);
        }
    }
    kill(qemu, SIGKILL);
    for (int id = 1; id < count; id++) if (processes[id].fd >= 0) kill(processes[id].pid, SIGKILL);
    return 0;
}
