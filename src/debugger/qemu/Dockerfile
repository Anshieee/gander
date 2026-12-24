# QEMU for programs of Linux x86-64, with the usual libraries of such a program.

# When two threads stop at the same moment, the QEMU of Debian mixes their answers and hangs. oneThread.c makes them wait.
# children.c gives a connection to each process that the program makes, and relay.c puts them all in one.
# descriptors.c keeps the connection of the debugger when the program closes all its descriptors.
# linksInRoot.c finds the libraries of a system whose links start with `/`, as in most firmware images.
FROM debian:trixie-slim AS build
RUN sed -i 's/Types: deb/Types: deb deb-src/' /etc/apt/sources.list.d/debian.sources && apt-get update -qq && apt-get install -y -qq --no-install-recommends dpkg-dev gcc libc6-dev linux-libc-dev libglib2.0-dev meson ninja-build pkg-config python3-distlib python3-venv >/dev/null
WORKDIR /source
RUN apt-get source -qq qemu >/dev/null && mv qemu-*/ qemu
COPY oneThread.c linksInRoot.c children.c descriptors.c relay.c ./
RUN gcc -O2 -Wall -Werror -o gander-relay relay.c
RUN cd qemu && sed -i 's/^int gdb_handlesig(/static int talk_to_gdb(/' gdbstub/user.c && grep -q '^static int talk_to_gdb(' gdbstub/user.c && sed -i '/^#include "internals.h"/r /source/oneThread.c' gdbstub/user.c && grep -q start_exclusive gdbstub/user.c
RUN cd qemu && sed -i -e 's/char \*full = g_build_filename(base, name, NULL);/char *full = find_in_root(name);/' -e '/^static QemuMutex lock;/r /source/linksInRoot.c' util/path.c && test $(grep -c find_in_root util/path.c) = 2
RUN cd qemu && sed -i -e 's/^void gdbserver_fork_start(void)/static void leave_children_start(void)/' -e 's/^void gdbserver_fork_end(/static void leave_children_end(/' gdbstub/user.c && test $(grep -c '^static void leave_children' gdbstub/user.c) = 2 && cat /source/children.c >> gdbstub/user.c
RUN cd qemu && sed -i 's/^void gdbserver_fork_start(void);/&\nint gdb_descriptor(void);\nbool gdb_move_descriptor(void);/' include/gdbstub/user.h && sed -i -e 's/get_errno(close(arg1))/get_errno(close_of_program(arg1))/' -e 's/get_errno(sys_close_range(/get_errno(close_range_of_program(/' -e 's/get_errno(dup2(arg1, arg2))/get_errno(dup2_of_program(arg1, arg2))/' -e 's/get_errno(dup3(arg1, arg2, host_flags))/get_errno(dup3_of_program(arg1, arg2, host_flags))/' -e '/^_syscall2(int, sys_getcwd1,/r /source/descriptors.c' linux-user/syscall.c && test $(grep -c 'get_errno([a-z0-9_]*_of_program(' linux-user/syscall.c) = 4
RUN cd qemu && ./configure --target-list=x86_64-linux-user --without-default-features --disable-system --disable-tools --disable-docs --disable-install-blobs >/dev/null && ninja -C build qemu-x86_64 >/dev/null

FROM debian:trixie-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends libatomic1 libglib2.0-0t64 socat libc6-amd64-cross libstdc++6-amd64-cross >/dev/null && rm -rf /var/lib/apt/lists/*
COPY --from=build /source/qemu/build/qemu-x86_64 /source/gander-relay /usr/bin/
COPY start.sh /start.sh
ENTRYPOINT ["/bin/sh", "/start.sh"]
