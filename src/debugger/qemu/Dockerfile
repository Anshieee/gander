# QEMU for programs of Linux x86-64, with the usual libraries of such a program.

# When two threads stop at the same moment, the QEMU of Debian mixes their answers and hangs. oneThread.c makes them wait, and lastTurn.c does it for the end.
# children.c gives a connection to each process that the program makes, and relay.c puts them all in one.
# descriptors.c keeps the connection of the debugger when the program closes all its descriptors.
# startProgram.c keeps the debugger when the program starts another one with `exec`.
# readMemory.c lets the debugger ask for memory that has nothing behind it.
# linksInRoot.c finds the libraries of a system whose links start with `/`, as in most firmware images.
FROM debian:trixie-slim AS build
RUN sed -i 's/Types: deb/Types: deb deb-src/' /etc/apt/sources.list.d/debian.sources && apt-get update -qq && apt-get install -y -qq --no-install-recommends dpkg-dev gcc libc6-dev linux-libc-dev libglib2.0-dev meson ninja-build pkg-config python3-distlib python3-venv >/dev/null
WORKDIR /source
RUN apt-get source -qq qemu >/dev/null && mv qemu-*/ qemu
COPY oneThread.c lastTurn.c linksInRoot.c children.c descriptors.c startProgram.c readMemory.c relay.c ./
RUN gcc -O2 -Wall -Werror -o gander-relay relay.c
RUN cd qemu && sed -i 's/^int gdb_handlesig(/static int talk_to_gdb(/' gdbstub/user.c && grep -q '^static int talk_to_gdb(' gdbstub/user.c && sed -i '/^#include "internals.h"/r /source/oneThread.c' gdbstub/user.c && grep -q start_exclusive gdbstub/user.c
RUN cd qemu && sed -i -e 's/char \*full = g_build_filename(base, name, NULL);/char *full = find_in_root(name);/' -e '/^static QemuMutex lock;/r /source/linksInRoot.c' util/path.c && test $(grep -c find_in_root util/path.c) = 2
RUN cd qemu && sed -i -e 's/^void gdbserver_fork_start(void)/static void leave_children_start(void)/' -e 's/^void gdbserver_fork_end(/static void leave_children_end(/' -e 's/^bool gdbserver_start(/static bool wait_for_gdb(/' -e 's/^void gdb_exit(/static void say_exit(/' -e 's/^void gdb_signalled(/static void say_signalled(/' gdbstub/user.c && test $(grep -c '^static void leave_children\|^static bool wait_for_gdb(\|^static void say_' gdbstub/user.c) = 5 && cat /source/children.c /source/lastTurn.c >> gdbstub/user.c
RUN cd qemu && sed -i 's/^void gdbserver_fork_start(void);/&\nint gdb_descriptor(void);\nbool gdb_move_descriptor(void);/' include/gdbstub/user.h && sed -i -e 's/get_errno(close(arg1))/get_errno(close_of_program(arg1))/' -e 's/get_errno(sys_close_range(/get_errno(close_range_of_program(/' -e 's/get_errno(dup2(arg1, arg2))/get_errno(dup2_of_program(arg1, arg2))/' -e 's/get_errno(dup3(arg1, arg2, host_flags))/get_errno(dup3_of_program(arg1, arg2, host_flags))/' -e '/^_syscall2(int, sys_getcwd1,/r /source/descriptors.c' linux-user/syscall.c && test $(grep -c 'get_errno([a-z0-9_]*_of_program(' linux-user/syscall.c) = 4
RUN cd qemu && sed -i 's/^static const char \*interp_prefix/const char *interp_prefix/' linux-user/main.c && sed -i 's/printf("Could not resolve %s\\n", exec_path);/pstrcpy(real_exec_path, PATH_MAX, exec_path); \/* a file without a name *\//' linux-user/main.c && grep -q 'pstrcpy(real_exec_path' linux-user/main.c && sed -i 's/F%x", fd);/&\n        qemu_set_cloexec(fd);/' gdbstub/user-target.c && grep -q qemu_set_cloexec gdbstub/user-target.c && sed -i -e 's/? safe_execveat(dirfd, exe, argp, envp, flags)/? start_program(dirfd, exe, argp, envp, flags, true)/' -e 's/: safe_execve(exe, argp, envp);/: start_program(AT_FDCWD, exe, argp, envp, 0, false);/' linux-user/syscall.c && n=$(grep -n '^static int do_execv(' linux-user/syscall.c | cut -d: -f1) && sed -i "$((n - 1))r /source/startProgram.c" linux-user/syscall.c && test $(grep -c '^const char \*interp_prefix' linux-user/main.c) = 1 && test $(grep -c '[?:] start_program(' linux-user/syscall.c) = 2
RUN cd qemu && sed -i -e 's/^            memcpy(buf, g2h(cpu, addr), l);/            if (!copy_for_debugger(buf, g2h(cpu, addr), l)) {\n                goto out_close;\n            }/' -e '/^#include "internal-target.h"/r /source/readMemory.c' accel/tcg/user-exec.c && test $(grep -c 'copy_for_debugger(' accel/tcg/user-exec.c) = 2
RUN cd qemu && ./configure --target-list=x86_64-linux-user --without-default-features --disable-system --disable-tools --disable-docs --disable-install-blobs >/dev/null && ninja -C build qemu-x86_64 >/dev/null

# The shell is the one that `system` starts. With one of the same processor, QEMU also has what it runs.
FROM debian:trixie-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends libatomic1 libglib2.0-0t64 socat libatomic1-amd64-cross libc6-amd64-cross libstdc++6-amd64-cross >/dev/null && dpkg --add-architecture amd64 && apt-get update -qq && cd /tmp && apt-get download -qq dash:amd64 && dpkg -x dash_*.deb dash && mkdir /usr/x86_64-linux-gnu/bin && cp dash/usr/bin/dash /usr/x86_64-linux-gnu/bin/sh && rm -rf /tmp/dash* /var/lib/apt/lists/*
COPY --from=build /source/qemu/build/qemu-x86_64 /source/gander-relay /usr/bin/
COPY start.sh /start.sh
ENTRYPOINT ["/bin/sh", "/start.sh"]
