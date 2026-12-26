# `gander run` watches the heap from inside QEMU

`--at bad-write` stops before a write outside of a block of `malloc`, or to one that is free, and `--at bad-read` before a read. gander tells our QEMU where `malloc`, `free` and
the others start, in the program and in its libraries. QEMU follows their calls and marks the bytes around each block and the blocks that are free,
and each write or read looks at the marks. The program keeps its own `malloc`.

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
- Fast functions such as `strlen` read more than the text on purpose. Valgrind and AddressSanitizer replace them with slow ones. gander says where they start, also the many
  that a resolver of IFUNC can choose, which are the addresses in its code. When one starts, QEMU looks at the bytes that it needs for its arguments, and then it can
  read and write anywhere. So one `memcpy` is one stop, with its real size.
- Other code can do it too, and gander does not know it. An aligned read with one good byte is good, as with `--partial-loads-ok` of Valgrind, and one of 16 bytes or more also when it is up to 128 bytes from another
  good one. So a loop of the program with such instructions can read up to 128 bytes too many without a stop.
- The loader of glibc has its own copies of these functions, without names, so its code can use any memory.
- A read of memory that nobody wrote yet is not a bad one. That needs a mark for each byte that the program copies, as in Valgrind.
