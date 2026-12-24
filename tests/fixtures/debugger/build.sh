#!/bin/sh
# Builds the program on Linux with gcc. The sessions in this folder are of this binary, so record them again after it:
#   GANDER_RECORD="ssh linux" bun test src/engine/debugging src/tui/run/debug.test.tsx
# It needs gdbserver there, and the program in the folder where ssh starts.
set -eu
cd "$(dirname "$0")"
gcc -Og -g0 -fno-inline -Wl,--build-id program.c -o program
