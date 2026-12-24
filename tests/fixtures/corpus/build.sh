# Builds the files with the parts of ELF and DWARF that we found in no package. It needs LLVM 23 and lld.
# The files are in the repo, because another version of a compiler gives other bytes.
set -eu
cd "$(dirname "$0")"
LLVM=${LLVM_BIN:-/opt/homebrew/opt/llvm/bin}
LLD=${LLD:-/opt/homebrew/opt/lld/bin/ld.lld}
objects=$(mktemp -d)
trap 'rm -r "$objects"' EXIT
compile() { out=$1; shift; "$LLVM/clang" --target=x86_64-linux-gnu -ffreestanding -ffile-prefix-map="$PWD=/src" -O1 -fPIC -w -c "$@" -o "$objects/$out.o"; }
link() { out=$1; shift; (cd "$objects" && "$LLD" -shared --unresolved-symbols=ignore-all "$@" -o out) && mv "$objects/out" "$out"; }

compile tlsdesc -mtls-dialect=gnu2 threads.c
compile threads threads.c
compile relocations ../elf/relocations.c
compile textrel textrel.s
compile frames frames.s
link tlsdesc.so tlsdesc.o
link emit-relocs.so --emit-relocs threads.o
link flags.so -F filter.so -f auxiliary.so -Bsymbolic -z origin -z interpose -z nodefaultlib -z global -z initfirst -rpath '$ORIGIN' threads.o
link android-relr.so --pack-dyn-relocs=android+relr --use-android-relr-tags relocations.o
link frames.so --eh-frame-hdr frames.o
link textrel.so -z notext textrel.o
for version in 2 3 4 5; do
  compile dwarf$version -std=c++20 -g -gdwarf-$version types.cpp
  link dwarf$version.so dwarf$version.o
done
compile type-units-4 -std=c++20 -g -gdwarf-4 -fdebug-types-section types.cpp
compile type-units-5 -std=c++20 -g -gdwarf-5 -fdebug-types-section -gpubnames types.cpp
compile dwarf64 -std=c++20 -g -gdwarf-5 -gdwarf64 types.cpp
compile names -std=c++20 -g -gdwarf-5 -glldb types.cpp
link type-units-4.so type-units-4.o
link type-units-5.so type-units-5.o
link dwarf64.so dwarf64.o
link debug-names.so --debug-names names.o
link no-sections.so -z nosectionheader dwarf5.o
link old-hash.so --hash-style=sysv dwarf5.o
# An object for a linker, with each kind of relocation that a compiler writes.
compile object -g -gz -fcommon -ffunction-sections object.c
compile object-fixed -fno-pic -mno-red-zone -mcmodel=kernel object.c
compile object-relocations object-relocations.s
compile object-labels object-labels.s
mv "$objects/object.o" "$objects/object-fixed.o" "$objects/object-relocations.o" "$objects/object-labels.o" .
# Version 4 has a .dwo file for each unit, and version 5 has both units in a .dwp file.
cp split.cpp "$objects"
for version in 4 5; do
  (cd "$objects" && for unit in FIRST OTHER; do
    "$LLVM/clang" --target=x86_64-linux-gnu -ffreestanding -fdebug-compilation-dir=/src -O1 -fPIC -g -gdwarf-$version -fdebug-types-section -gsplit-dwarf -D$unit -c split.cpp -o split-$version.$unit.o
  done)
  link split-$version.so split-$version.FIRST.o split-$version.OTHER.o
done
mv "$objects"/split-4.*.dwo .
"$LLVM/llvm-dwp" -o split-5.so.dwp "$objects"/split-5.FIRST.dwo "$objects"/split-5.OTHER.dwo
