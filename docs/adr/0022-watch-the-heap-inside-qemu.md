# `gander run` watches the heap from inside QEMU

`--at bad-write` stops before a write outside of a block of `malloc`, or to one that is free. gander tells our QEMU where `malloc`, `free` and
the others start, in the program and in its libraries. QEMU follows their calls and marks the bytes around each block and the blocks that are free,
and each write looks at the marks. The program keeps its own `malloc`.

## Considered options

- **Another `malloc` with `LD_PRELOAD`**, as Electric Fence and QASan do. It does not work in a static program, and all addresses change, so
  a stop would not have the addresses of the other runs.
- **Another `malloc` in place of the real one**, as Valgrind and `gander emulate` do. It can leave more space between two blocks, and then it also sees a
  write that jumps far. But the program does not run as it does alone, and an exploit depends on what is next to a block.

## Consequences

- A write that goes over the end and into the next block without touching what is between them is not seen.
- Code of `malloc` can write anywhere, and at the end of a thread glibc runs some of it without a call to `free`. A stripped library does not have names for it, so gander
  takes the code around `malloc` until the next public function that is not of the heap: the linker keeps the code of one source file together.
- Each instruction stops once for each block, because an overflow is most times a loop.
- Reads are not checked: fast functions such as `strlen` read more than the text on purpose.
