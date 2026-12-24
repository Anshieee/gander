#!/bin/sh
# PROTOTYPE. sh build.sh <capstone 5.0.9 source>; writes to build/
set -eu
source=$1
here=$(cd "$(dirname "$0")" && pwd)
out=$here/build
flags="-DCMAKE_BUILD_TYPE=Release -DCAPSTONE_ARCHITECTURE_DEFAULT=OFF -DCAPSTONE_X86_SUPPORT=ON -DCAPSTONE_ARM64_SUPPORT=ON -DCAPSTONE_BUILD_TESTS=OFF -DCAPSTONE_BUILD_CSTOOL=OFF -DCAPSTONE_BUILD_SHARED_LIBS=OFF"
cmake -S "$source" -B "$out/native" $flags -DCMAKE_POSITION_INDEPENDENT_CODE=ON
cmake --build "$out/native" -j 8
cc -O3 -shared -fPIC -I"$source/include" "$here/shim.c" "$out/native/libcapstone.a" -o "$out/shim.dylib"
emcmake cmake -S "$source" -B "$out/wasm" $flags -DCMAKE_C_FLAGS=-O3
cmake --build "$out/wasm" -j 8
emcc -O3 -I"$source/include" "$here/shim.c" "$out/wasm/libcapstone.a" -o "$out/shim.wasm" --no-entry \
  -sSTANDALONE_WASM -sALLOW_MEMORY_GROWTH -sEXPORTED_FUNCTIONS=_shim_decode,_malloc,_free
