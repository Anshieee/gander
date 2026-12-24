#!/bin/bash
# Compiles real programs with many compilers, and keeps the table of each switch. It needs Linux and Docker:
#   bash build.sh <work folder>
# Copy the folder `out` that it makes, and then: bun tools/corpus/main.ts switches <out>
set -eu
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1/source"
work=$(cd "$1" && pwd)
cp "$here/compile.sh" "$work/"
cd "$work/source"
cp "$here/odd.c" .

download() { # name, address, SHA-256
  [ -d "$1" ] && return
  curl -sSfL -o "$1.pack" "$2"
  echo "$3  $1.pack" | sha256sum -c --quiet
  python3 -I - "$1.pack" "$1" <<'PYTHON'
import os, shutil, sys
pack, name = sys.argv[1:]
kind = "zip" if open(pack, "rb").read(2) == b"PK" else "tar"
if kind == "zip": shutil.unpack_archive(pack, name + ".all", "zip")
else:
    import tarfile
    tarfile.open(pack).extractall(name + ".all", filter="data")
os.rename(os.path.join(name + ".all", os.listdir(name + ".all")[0]), name)
os.rmdir(name + ".all")
PYTHON
}
download sqlite https://www.sqlite.org/2024/sqlite-amalgamation-3460000.zip 712a7d09d2a22652fb06a49af516e051979a3984adb067da86760e60ed51a7f5
download lua https://www.lua.org/ftp/lua-5.4.7.tar.gz 9fbf5e28ef86c69858f6d3d34eccc32e911c1a28b4120ff3e84aaa70cfbf1e30
download zlib https://zlib.net/fossils/zlib-1.3.1.tar.gz 9a93b2b7dfdac77ceba5a558a580e74667dd6fede4585b91eefb60f03b72df23
download tcc https://download.savannah.gnu.org/releases/tinycc/tcc-0.9.27.tar.bz2 de23af78fca90ce32dff2dd45b3432b2334740bb9bb7b05bf60fdbfc396ceb9c

# Each program is one file.
echo '#include "sqlite/sqlite3.c"' > sqlite.c
echo '#include "zlib/inflate.c"' > zlib.c
echo '#include "tcc/tcc.c"' > tcc.c
printf '#define CONFIG_TCCDIR "/usr/lib/tcc"\n#define TCC_VERSION "0.9.27"\n#define GCC_MAJOR 4\n#define GCC_MINOR 9\n' > tcc/config.h
{
  printf '#define MAKE_LIB\n#include "lua/src/lprefix.h"\n'
  printf '#include "lua/src/%s.c"\n' lzio lctype lopcodes lmem lundump ldump lstate lgc llex lcode lparser ldebug lfunc lobject \
    ltm lstring ltable ldo lvm lapi lauxlib lstrlib ltablib lmathlib loslib liolib lbaselib
} > lua.c

compile() { sudo -n docker run --rm -e ONLY_ODD="${ONLY_ODD:-}" -v "$work:/work" "$1" sh /work/compile.sh "$2" "$3" "${4:-}"; }
(compile debian/eol:wheezy wheezy gcc; compile debian/eol:buster buster gcc; compile debian:12 bookworm "gcc clang" clang) &
(compile debian/eol:jessie jessie "gcc clang" clang; compile debian:sid sid "gcc clang" clang) &
wait
