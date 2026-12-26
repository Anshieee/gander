#!/bin/sh
# Makes what needs to run the programs, on x86-64 Linux with gdb: sh finish-hard.sh <output folder of build-hard.sh>
# It makes the core dump of the case database, and a file of the old version of the case ledger.
set -eu
out=$(cd "$1" && pwd)
work=$(mktemp -d)
cp "$out/database/program" "$work"
cd "$work"
gdb -q -batch -ex "run < $out/checks/core.sql > /dev/null" -ex "gcore core" ./program >/dev/null 2>&1
cp core "$out/database/core"
rm -r "$work"
rm -f "$out/ledger/book.old"
printf '%s\t%s\t%s\t%s\t%s\n' 2026-12-01 250000 work salary 1 2026-12-02 -80000 rent december 1 2026-12-03 -1250 food 'bread and milk' 1 \
  2026-12-03 -420 food bread 0 2026-12-05 -3300 trips 'train to the city' 1 2026-12-07 -990 food 'bread and butter' 0 2026-12-24 -5600 gifts '' 0 |
  "$out/ledger/old" import "$out/ledger/book.old"
