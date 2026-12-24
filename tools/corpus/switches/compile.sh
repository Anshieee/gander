#!/bin/sh
# Runs in a container of build.sh: sh compile.sh <name of the system> <compilers> [packages]
# It compiles the programs in /work/source, and writes to /work/out each one with the tables of its switches.
# Nothing that was downloaded runs here.
export DEBIAN_FRONTEND=noninteractive
system=$1; compilers=$2; packages=$3
(apt-get update && { apt-get install -y --no-install-recommends --force-yes gcc libc6-dev binutils $packages ||
  apt-get install -y --no-install-recommends gcc libc6-dev binutils $packages; }) > "/work/log.$system" 2>&1
mkdir -p /work/out

compile() { # compiler, optimization, pic or abs, program, options
  cc=$1; name=$system-$(basename "$1")-$version-$4-$2-$3; out=/work/out/$name; assembly=/tmp/$name.s
  [ -s "$out.tables" ] && return
  code=-fPIC; link=-shared
  if [ "$3" = abs ]; then
    code=-fno-pic; link="-nostartfiles -Wl,-e,0"
    $cc -no-pie -E -x c /dev/null > /dev/null 2>&1 && link="$link -no-pie"
  fi
  $cc -w -"$2" $code -fno-asynchronous-unwind-tables -S $5 "/work/source/$4.c" -o "$assembly" 2>> "/work/log.$system" || { echo "not compiled: $name"; return; }
  # The labels of code and of tables become symbols: .L4 is L.4, and .LJTI0_1 is L.JTI0_1.
  sed -E -i 's/\.L([0-9]+)\b/L.\1/g; s/\.L(BB|JTI)([0-9]+_[0-9]+)\b/L.\1\2/g' "$assembly"
  $cc -c "$assembly" -o "/tmp/$name.o" 2>> "/work/log.$system" &&
    $cc $link -Wl,--unresolved-symbols=ignore-all "/tmp/$name.o" -o "$out" 2>> "/work/log.$system" || { echo "not linked: $name"; return; }
  # One line for each table: its label, and the label of each entry. Old versions of clang give a name to an
  # entry before the table, as in .L0_0_set_3 = L.BB0_3-L.JTI0_0.
  awk '$2 == "=" { split($3, part, "-"); entry[$1] = part[1]; next }
    ($1 == ".long" || $1 == ".quad") && ($2 in entry) { $2 = entry[$2] }
    /^L\.[A-Za-z0-9_]+:/ { table = $1; sub(":", "", table); count = 0; next }
    table != "" && ($1 == ".long" || $1 == ".quad") && $2 ~ /^L\./ { split($2, part, "-"); if (count++ == 0) printf "\n%s", table; printf " %s", part[1]; next }
    $1 == ".align" || $1 == ".p2align" { next }
    { table = "" }' "$assembly" > "$out.tables"
}

for cc in $compilers; do
  version=$($cc --version | grep -oE '[0-9]+\.[0-9]+(\.[0-9]+)?' | head -1)
  for how in "O0 pic" "O1 abs" "O2 pic" "O2 abs" "O3 pic" "Os abs"; do
    set -- $how
    compile "$cc" "$1" "$2" odd ""
    [ -n "$ONLY_ODD" ] && continue
    compile "$cc" "$1" "$2" tcc "-I/work/source/tcc -DONE_SOURCE=1 -DTCC_TARGET_X86_64"
    compile "$cc" "$1" "$2" lua "-I/work/source/lua/src"
    compile "$cc" "$1" "$2" zlib "-I/work/source/zlib"
    case $how in "O2 pic" | "O2 abs" | "Os abs") compile "$cc" "$1" "$2" sqlite "" ;; esac
  done
done
