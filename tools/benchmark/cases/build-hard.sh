#!/bin/sh
# Builds the hard cases, on any Linux with gcc for x86-64 (CROSS=x86_64-linux-gnu- when it is not x86-64):
# sh build-hard.sh <seed> <folder with sqlite-amalgamation-3460100, mujs-1.3.5, janet.c, janet.h and shell.c of Janet 1.36.0> <output folder>
set -eu
seed=$1 sources=$(cd "$2" && pwd) out=$3
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out/checks" && out=$(cd "$out" && pwd)
gcc=${CROSS:-}gcc gxx=${CROSS:-}g++ strip=${CROSS:-}strip
define="-DSEED=${seed}u"
work=$(mktemp -d)
sqlite=$sources/sqlite-amalgamation-3460100
common="-DSQLITE_THREADSAFE=0 -DSQLITE_OMIT_LOAD_EXTENSION -DSQLITE_DEFAULT_MEMSTATUS=0"

change() { # change <file> <text> <other text>: the text has to be there once
  python3 - "$@" <<'P'
import sys
path, old, new = sys.argv[1:]
text = open(path).read()
assert text.count(old) == 1, (path, old, text.count(old))
open(path, "w").write(text.replace(old, new))
P
}

# database: the output of replace() grows by half of what the next replacements can need.
mkdir -p "$out/database"
cp "$sqlite"/*.[ch] "$work"
change "$work/sqlite3.c" '(int)nOut + (nOut - nStr - 1))' '(int)nOut + (nOut - nStr - 1)/2)'
(cd "$work" && $gcc -O2 -static $common -o "$out/checks/database-symbols" shell.c sqlite3.c -lm && $strip -o "$out/database/program" "$out/checks/database-symbols") &
(cd "$work" && $gcc -O1 -g -fsanitize=address $common -o "$out/checks/database-asan" shell.c sqlite3.c -lm) &

# engine: Array.prototype.sort does not stop the garbage collector while it has values where the collector does not look.
mkdir -p "$out/engine"
cp -r "$sources/mujs-1.3.5" "$work/engine"
change "$work/engine/jsarray.c" '	++J->gcpause;

	if (js_try(J)) {
		--J->gcpause;
' '	if (js_try(J)) {
'
change "$work/engine/jsarray.c" '	--J->gcpause;

	js_endtry(J);' '	js_endtry(J);'
(cd "$work/engine" && $gcc -O2 -static -o "$out/checks/engine-symbols" one.c main.c -lm && $strip -o "$out/engine/program" "$out/checks/engine-symbols") &
(cd "$sources/mujs-1.3.5" && $gcc -O2 -static -o "$out/checks/engine-right" one.c main.c -lm) &
(cd "$work/engine" && $gcc -O1 -g -fsanitize=address -o "$out/checks/engine-asan" one.c main.c -lm) &
cp "$here/engine/report.js" "$out/engine/crash.js"

# versions: the old one goes back too far when it looks for a text that repeats inside itself.
mkdir -p "$out/versions" "$work/old" "$work/new"
cp "$sources"/janet.[ch] "$sources/shell.c" "$work/old" && cp "$work/old"/* "$work/new"
change "$work/old/janet.c" 'while (j && pat[j] != pat[i]) j = lookup[j - 1];' 'if (j && pat[j] != pat[i]) j = 0;'
(cd "$work/old" && $gcc -O2 -static -I. -o "$out/checks/versions-old" janet.c shell.c -lm -lpthread && $strip -o "$out/versions/old" "$out/checks/versions-old") 2>/dev/null &
(cd "$work/new" && $gcc -O3 -fno-plt -falign-functions=32 -static -I. -o "$out/checks/versions-new" janet.c shell.c -lm -lpthread && $strip -o "$out/versions/new" "$out/checks/versions-new") 2>/dev/null &

# The right source with the options of the old one: what only the compiler changes is the same in both.
(cd "$work/new" && $gcc -O2 -static -I. -o "$out/checks/versions-right" janet.c shell.c -lm -lpthread) 2>/dev/null &

# ledger: two versions of a program, each one with its format.
mkdir -p "$out/ledger"
for version in 1 2; do $gxx -std=c++17 -O2 -static -s "$define" "-DFORMAT=$version" -o "$out/ledger/$([ $version = 1 ] && echo old || echo new)" "$here/ledger/ledger.cpp" & done
wait

# firmware-page and firmware-wifi: the same router, each one with one mistake between two libraries.
firmware() { # firmware <case> <mistake> <folder> <more options>
  root=$3 && mkdir -p "$root/lib" "$root/usr/sbin" "$root/etc"
  so="$gcc -shared -fPIC -O2 $define -D$2 $4 -L$root/lib"
  cp "$out/libsqlite3.so" "$root/lib/"
  $so -o "$root/lib/libutil.so" "$here/firmware/util.c"
  $so -o "$root/lib/libcfg.so" "$here/firmware/cfg.c" -lutil
  $so -o "$root/lib/libhttp.so" "$here/firmware/http.c" -lutil
  for tool in webd wifid timed cfgtool; do $gcc -O2 $define $4 "-I$sqlite" "-L$root/lib" -Wl,-rpath-link,"$root/lib" -o "$root/usr/sbin/$tool" "$here/firmware/$tool.c" -lhttp -lcfg -lutil -lsqlite3; done
  cp "$here/firmware/settings" "$root/etc/settings"
}
$gcc -shared -fPIC -O2 $common -o "$out/libsqlite3.so" "$sqlite/sqlite3.c"
for one in page:MISTAKE_LENGTH wifi:MISTAKE_FOLD; do
  name=firmware-${one%%:*}
  mkdir -p "$out/$name"
  firmware "$name" "${one#*:}" "$out/$name/rootfs" ""
  mkdir -p "$out/checks/symbols" && cp "$out/$name"/rootfs/lib/lib[uch]*.so "$out/checks/symbols" && mkdir -p "$out/checks/symbols/$name" && mv "$out"/checks/symbols/*.so "$out/checks/symbols/$name"
  $strip "$out/$name"/rootfs/lib/*.so "$out/$name"/rootfs/usr/sbin/*
  libc=$(dirname "$($gcc -print-file-name=libc.so.6)")
  for file in libc.so.6 libm.so.6 ld-linux-x86-64.so.2; do cp -L "$libc/$file" "$out/$name/rootfs/lib/"; done
  mkdir "$out/$name/rootfs/lib64" && cp -L "$libc/ld-linux-x86-64.so.2" "$out/$name/rootfs/lib64/" # the programs name this path
  firmware "$name" "${one#*:}" "$out/checks/$name" "-g -fsanitize=address"
done
rm "$out/libsqlite3.so"
for file in database/program engine/program versions/old versions/new ledger/old ledger/new checks/database-asan checks/engine-asan; do test -s "$out/$file"; done
rm -rf "$work"
cp "$here/database/core.sql" "$out/checks/"
echo "Now, on x86-64 Linux: sh finish-hard.sh $out"
