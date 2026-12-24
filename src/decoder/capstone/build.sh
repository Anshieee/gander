#!/bin/sh
# Builds capstone.wasm. It needs Emscripten and CMake: sh build.sh <source of Capstone 5.0.9>
set -eu
source=$1
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
emcmake cmake -S "$source" -B "$out" -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS=-O3 \
  -DCAPSTONE_ARCHITECTURE_DEFAULT=OFF -DCAPSTONE_X86_SUPPORT=ON \
  -DCAPSTONE_BUILD_TESTS=OFF -DCAPSTONE_BUILD_CSTOOL=OFF -DCAPSTONE_BUILD_SHARED_LIBS=OFF
cmake --build "$out" -j 8
emcc -O3 -I"$source/include" "$here/decode.c" "$out/libcapstone.a" -o "$here/capstone.wasm" --no-entry \
  -sSTANDALONE_WASM -sALLOW_MEMORY_GROWTH -sEXPORTED_FUNCTIONS=_decode_block,_format,_malloc
cp "$source/LICENSE.TXT" "$here/LICENSE.TXT"
