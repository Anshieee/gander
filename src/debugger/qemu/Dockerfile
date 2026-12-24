# QEMU for programs of Linux x86-64, with the usual libraries of such a program.
FROM debian:trixie-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends qemu-user socat libc6-amd64-cross libstdc++6-amd64-cross >/dev/null && rm -rf /var/lib/apt/lists/*
COPY start.sh /start.sh
ENTRYPOINT ["/bin/sh", "/start.sh"]
