#!/bin/sh
# Builds our own cases, on x86-64 Linux with gcc, g++ and Go: sh build.sh <seed> <folder with lua-5.4.7> <output folder>
set -eu
seed=$1 lua=$2 out=$3
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out/relay" "$out/archive" "$out/serial" "$out/script" "$out/checks"
gcc -O2 -static -s "-DSEED=${seed}u" -o "$out/relay/program" "$here/relay/relay.c" &
g++ -O2 -static -s "-DSEED=${seed}u" -o "$out/serial/program" "$here/serial/serial.cpp" &
CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.seedText=$seed" -o "$out/archive/program" "$here/archive/archive.go" &
rm -rf "$out/lua" && cp -r "$lua" "$out/lua"
# The mistake: the new size of a buffer does not count what the buffer already has.
sed -i 's/if (newsize < B->n + sz)  .*/if (newsize < sz)/' "$out/lua/src/lauxlib.c"
grep -q 'if (newsize < sz)$' "$out/lua/src/lauxlib.c"
cd "$out/lua/src"
sources=$(ls *.c | grep -v '^luac\.c$')
gcc -O2 -static -DLUA_USE_POSIX -o ../../checks/lua-symbols $sources -lm 2>/dev/null &
gcc -O1 -g -fsanitize=address -DLUA_USE_POSIX -o ../../checks/lua-asan $sources -lm 2>/dev/null &
wait
cd "$out" && rm -rf lua
strip -o script/program checks/lua-symbols
cp "$here/script/report.lua" script/crash.lua
cp "$here/archive/message.txt" checks/message.txt
./archive/program checks/message.txt archive/packed.gar
ls -l */program checks
