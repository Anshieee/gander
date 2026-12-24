# Can gander use Icicle to emulate, step back, and learn what instructions do?

**Answer: yes, as a library in a small Rust program of ours, which also adds the ARM64 operations
that Icicle does not have.**
The decision is in [ADR 0006](../../docs/adr/0006-one-protocol-for-running-code.md).

Icicle at `ee87d6c`, Rust 1.96, on an M1 Max. `GHIDRA_SRC` must point to a Ghidra checkout with
the x86 and AARCH64 languages.

```sh
cc -O2 -ffp-contract=off -DNATIVE functions.c -o build/native && ./build/native > build/native.txt
zig cc -target x86_64-linux-musl -O2 -ffp-contract=off -ffreestanding -nostdlib -static \
  -fno-stack-protector functions.c -o build/x86_64.elf   # the same for aarch64
cargo build --release
spike-emulator check build/x86_64.elf x86_64 | diff build/native.txt -
spike-emulator back|crash|speed build/x86_64.elf x86_64
spike-emulator show build/x86_64.elf x86_64 sort         # what each instruction does
```

## Icicle's own GDB server is not enough

On x86-64 its function that writes registers is empty (`icicle-gdb/src/arch.rs`). A client cannot
set the arguments of a function. We found this by reading, and used the library instead.

## Results

| | x86-64 | ARM64 |
|---|---|---|
| Same result and memory as the same C code compiled for the M1, 6 functions with 200 inputs | 1200 of 1200 | 800 of 1200, and 1200 with our additions |
| Going back: 400 jumps in a run of about 70,000 steps | all states right | all states right |
| Slowest jump back | 0.2 ms | 0.2 ms |
| Read of a bad address | stops, gives the address | stops, gives the address |
| Speed with the JIT, CRC loop | about 1000 million/s | about 160 million/s |
| Ready to run | 0.1 s | 0.1 s |

The 400 ARM64 failures were two vector instructions that Icicle does not implement, `ext` and
`ucvtf`. It stopped with `UnimplementedOp` and gave no wrong result.

It also reports reads of memory that was never written. That is useful for crash work.

## What instructions do (p-code), on code from Apple's clang

| | x86-64 | ARM64 |
|---|---|---|
| Instructions | 905,000 reachable | 999,996 |
| Time, with text | 1.3 s | 1.7 s |
| Not translated | 0.5%, the ones we saw are vector instructions | none |
| Use an operation the emulator cannot run | 0.1% | 0.15%, and 0.01% with our additions |

For types we need moves, loads, stores and arithmetic, and those are there. The ARM64 numbers in the
last row come from every eighth instruction of the whole file, 2.9 million in total. Most of the 0.01%
is `brk`, which stops on purpose.

On x86-64 the missing part is harder. Icicle cannot translate operations on 32-byte and 64-byte values,
so many AVX2 and AVX-512 instructions fail. That is a limit of Icicle, and not a missing function.

## Adding what is missing on ARM64

`src/arm64.rs` adds 12 operations through Icicle's public `set_helper`, so we do not need a fork.
`LOAcquire`, used by atomic instructions, was 89% of what was missing.

```sh
python3 -I arm64-ops.py && cc -O1 -march=armv8.1-a arm64-ops.c build/ops.S -o build/ops-native
build/ops-native 72 > build/ops-native.txt
echo 'void _start(void){for(;;);}' > build/start.c
zig cc -target aarch64-linux-musl -mcpu=generic+lse -nostdlib -static build/start.c build/ops.S -o build/ops.elf
spike-emulator ops build/ops.elf arm64 build/ops.txt | python3 -I compare.py build/ops-native.txt /dev/stdin build/ops.txt
```

This runs 72 instructions with 100 random inputs each, on the M1 and in Icicle. All 7200 results are the
same, with and without the JIT. The test found a real mistake in our first version: a write to an 8-byte
vector register must clear the upper half, and Ghidra's description leaves that out for these operations.

Some forms are refused on purpose, such as `ushl v2.2s` and `ucvtf v2.4s`. Icicle does not tell the
function how many arguments it got, so these look the same as another form. The emulator stops. The counts
above still treat them as supported.

## What it does not show

- System calls, threads, or a whole program. Only single functions ran.
- Going back after the user changes a register or memory. Icicle goes back by restoring a snapshot
  and running again, so a change made by hand would be lost. We must save a snapshot after each
  change.
- Vector and floating point instructions beyond the ones in these tests.

## Can the analysis use p-code without the Rust program?

Maybe. The three crates that translate instructions (`pcode`, `sleigh-runtime`, `sleigh-compile`)
compile to WebAssembly with `RUSTFLAGS='--cfg getrandom_backend="custom"'`. We did not run the
result.
