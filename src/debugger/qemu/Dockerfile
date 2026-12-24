# QEMU for programs of Linux x86-64, with the usual libraries of such a program.

# When two threads stop at the same moment, the QEMU of Debian mixes their answers and hangs. oneThread.c makes them wait.
FROM debian:trixie-slim AS build
RUN sed -i 's/Types: deb/Types: deb deb-src/' /etc/apt/sources.list.d/debian.sources && apt-get update -qq && apt-get install -y -qq --no-install-recommends dpkg-dev gcc libc6-dev libglib2.0-dev meson ninja-build pkg-config python3-distlib python3-venv >/dev/null
WORKDIR /source
RUN apt-get source -qq qemu >/dev/null && mv qemu-*/ qemu
COPY oneThread.c .
RUN cd qemu && sed -i 's/^int gdb_handlesig(/static int talk_to_gdb(/' gdbstub/user.c && grep -q '^static int talk_to_gdb(' gdbstub/user.c && sed -i '/^#include "internals.h"/r /source/oneThread.c' gdbstub/user.c && grep -q start_exclusive gdbstub/user.c
RUN cd qemu && ./configure --target-list=x86_64-linux-user --without-default-features --disable-system --disable-tools --disable-docs --disable-install-blobs >/dev/null && ninja -C build qemu-x86_64 >/dev/null

FROM debian:trixie-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends libatomic1 libglib2.0-0t64 socat libc6-amd64-cross libstdc++6-amd64-cross >/dev/null && rm -rf /var/lib/apt/lists/*
COPY --from=build /source/qemu/build/qemu-x86_64 /usr/bin/
COPY start.sh /start.sh
ENTRYPOINT ["/bin/sh", "/start.sh"]
