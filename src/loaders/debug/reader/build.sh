#!/bin/sh
# Builds debug-reader.wasm. It needs Rust with the target wasm32-unknown-unknown.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
# The module would keep the folders of the computer that built it.
export RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$(rustc --print sysroot)=/rust --remap-path-prefix=$here=/reader"
cargo build --manifest-path "$here/Cargo.toml" --release --locked --target wasm32-unknown-unknown --target-dir "$out"
cp "$out/wasm32-unknown-unknown/release/debug_reader.wasm" "$here/debug-reader.wasm"
