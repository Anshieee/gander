#!/bin/sh
# Builds the programs on Linux with gcc. The sessions in this folder are of these binaries, so record them again after it:
#   GANDER_RECORD="ssh linux" bun test src/engine/debugging src/tui/run/debug.test.tsx
# It needs gdbserver there, and the programs in the folder where ssh starts.
set -eu
cd "$(dirname "$0")"
for name in program threads; do
  gcc -Og -g0 -fno-inline -Wl,--build-id "$name.c" -o "$name"
done
