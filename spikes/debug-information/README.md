# Spike: reading DWARF and PDB

**Question.** Can we use `gimli` and `ms-pdb`, or do they hide records that they do not know?
Can they run as WebAssembly, like Capstone?

**Answer.** Yes to both. Each record arrives with its kind and its raw bytes, also when the library does
not know the kind. The results match LLVM. WebAssembly gives the same output and takes 1.2 to 1.5 times as long.
The decision is in [ADR 0011](../../docs/adr/0011-read-debug-information-with-libraries.md).

`gimli` 0.34.1, `ms-pdb` at `2081a0d`, Rust 1.96, LLVM 22, on an M1 Max.

```sh
cargo build --release
cargo build --release --lib --target wasm32-unknown-unknown
spike-debug-information file.pdb                       # group, kind, count, bytes
bun run-wasm.ts spike_debug_information.wasm file.pdb  # the same, in WebAssembly
python3 -I tools/compare_pdb.py spike-debug-information llvm-pdbutil file.pdb
python3 -I tools/compare_dwarf.py spike-debug-information llvm-dwarfdump file.elf
```

## Do we get everything?

Number of records, ours and LLVM's. Sizes in bytes were compared for PDB too.

| File | Records | LLVM |
|---|---|---|
| 7 PDBs: MSVC, clang and Windows components | 321,965 | the same |
| Rust program, DWARF 4, 66 MB | 9,069,177 | the same |
| C++ library for macOS, DWARF 4 and 5 | 1,816,913 | the same |
| C++ for Linux, 3 variants | 2,208,483 | the same |
| Go program, DWARF 5 | 537,218 | the same |

LLVM knows a few names that `gimli` does not, such as `DW_AT_GO_kind` (0x2900) and
`DW_TAG_LLVM_ptrauth_type` (0x4300). `gimli` still returns the number and the value, so we only add names.

`llvm-pdbutil --sym-stats` counts too many records when a module has no stream. Its own listing,
`--symbols`, agrees with us. Do not use those totals as a reference.

## What the libraries leave to us

| Case | What happens |
|---|---|
| Unknown PDB symbol or type | Kind and raw bytes. In these files: `S_ENVBLOCK`, `S_SEPCODE` |
| Unknown kind inside a PDB field list | The rest of that list cannot be read, because fields have no size. The bytes are available |
| A PDB record with a wrong size | The iterator **stops without an error**. We must check that no bytes are left |
| Unknown DWARF tag or attribute | Number and value |
| Unknown DWARF form | An error, and the rest of the unit is lost. The format does not give the size |
| `__apple_names`, `.debug_gnu_pubnames`, `.debug_gdb_scripts` | `Dwarf::load` does not read them |

`tools/damage.py` changes one value at a time to show these cases.

## Speed

| File | Native | WebAssembly |
|---|---|---|
| DWARF, 66 MB file | 0.64 s | 0.76 s |
| DWARF, 9 MB file | 0.13 s | 0.16 s |
| PDB, 7 MB file with types | 0.05 s | 0.08 s |

This reads each attribute, line and expression, and only counts them. The module is 0.8 MB and needs the
whole file in its memory.

## Damaged files

`tools/random-damage.ts` changes 20 random bytes per run: 20,000 runs on two PDBs and 1,500 on an ELF file.
Seven runs crashed, all on one PDB. In the case we looked at, the damaged byte was the page count in the
header. A crash stops the WebAssembly module and not gander. The test first found two mistakes in our own
code: an endless loop on bad padding, and sizes that were not checked.

## What it does not show

- PDBs of more than 7 MB, compressed PDBs (MSFZ), or old C11 line tables.
- DWARF in separate `.dwo` files. The split file here only had its skeleton read.
- The contents of location and range lists. Only expressions stored inside entries were read.
- Whether the values are right. Counts and sizes were compared, and not each field.
- Moving the records to TypeScript and building our model from them.
