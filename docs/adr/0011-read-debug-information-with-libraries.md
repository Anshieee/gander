---
status: accepted
---

# Read DWARF and PDB with `gimli` and `ms-pdb`, as WebAssembly

gander reads DWARF with `gimli` and PDB with Microsoft's `ms-pdb`. A small Rust module of our own calls
them, runs as WebAssembly, and returns records in batches.

In `spikes/debug-information`, both returned the same records as LLVM, and records with an unknown kind
arrived as raw bytes. That is what [ADR 0005](0005-explain-every-byte.md) asks for.

## Considered options

- **Our own readers in TypeScript**: full control, but a lot of work that these libraries already do well.
- **The libraries as native code**: up to 1.5 times faster, but it needs a build for each system, and a
  bug can crash gander. The input is untrusted.

## Consequences

- Our module checks that each iterator reached the end, because `ms-pdb` stops without an error on a
  damaged record. The bytes that remain are reported as unknown.
- We keep our own list of names for kinds that the libraries do not know.
- Sections that `gimli` does not read, such as `__apple_names`, are our work.
- The module has a limit of time and memory. A failure in it is a result, and gander continues.
