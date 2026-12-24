# Is Capstone fast and correct enough from Bun, and should it be native or WebAssembly?

**Answer: yes, as WebAssembly**, behind a small C function that decodes a whole block in one
call. The decision is in [ADR 0010](../../docs/adr/0010-capstone-as-webassembly.md).

```sh
cd spikes/instruction-decoding && bun install
sh build.sh <Capstone 5.0.9 source>
bun bench.ts <thin Mach-O file> 10
llvm-objdump -d --no-show-raw-insn --print-imm-hex --section=__text --stop-address=... <file> | bun accuracy.ts <file> 10
llvm-objdump ... --x86-asm-syntax=intel ... | bun reachable.ts <x86-64 file> 10
```

## Speed

The first 10 MB of code in Apple's `clang`, on an M1 Max with Bun 1.4.5:

| | x86-64 | ARM64 |
|---|---|---|
| Capstone native, with registers | 0.68 s | 2.55 s |
| Capstone WebAssembly, with registers | 0.79 s | 2.02 s |
| Capstone WebAssembly, without registers | 0.61 s | 1.88 s |
| iced-x86, without registers | 0.11 s | |
| One screen of text, WebAssembly | 0.03 ms | 0.08 ms |

The WebAssembly file is 1.5 MB and is ready in about 7 ms. We did not look for the reason why
native is slower on ARM64.

iced-x86 is much faster when only the instruction is needed. With registers it ran at 11 MB/s
in a run over 5 MB, about the same as Capstone, because each instruction then needs several
calls from JavaScript.

## Correctness, compared with LLVM 22

- **ARM64:** all 2,499,968 instructions have the same name, and all 554,263 branch targets match.
- **x86-64:** we compared the 1,917,879 instructions that can be reached from function starts.
  Capstone and iced-x86 agree on every size and every branch target. Neither can decode 34 of
  the addresses. The example we looked at is not code: the walk ran into data.
- A straight sweep over x86-64 is not a fair test. This file has jump tables between its
  functions, and every decoder gives meaningless instructions there.

## What it does not show

- Operands were not compared, only names, sizes and branch targets. On x86-64 names were
  compared only in the straight sweep.
- Only code from one program was used. Rare instructions need their own test files.
- Register lists were read but not checked.
