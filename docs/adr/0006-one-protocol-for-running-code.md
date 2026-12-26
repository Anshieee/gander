---
status: proposed
---

# One protocol for debuggers and emulators

The debugger and the emulator are first class. gander has one client for the GDB Remote Serial
Protocol, written in TypeScript. It talks to `gdbserver` on Linux, to ntoseye for Windows processes
and the Windows kernel, and to **our own small Rust program that uses Icicle as a library**. A file,
a live process and an emulator offer the same `Memory` interface, so the views work on all of them.

Icicle passed its spike (`spikes/emulator`) on x86-64. The status is "proposed" until ntoseye has
also been tried. `gdbserver` 15.1 works.

## Considered options

- **Icicle's own GDB server**: it ignores writes to registers on x86-64, so it cannot run a function
  with arguments we choose.
- **Unicorn** for emulation: mature, but GPLv2 and without an easy way to step back. It is the second
  choice.
- **Our own KDNET client** for the Windows kernel: a lot of work that ntoseye has already done.

## Consequences

- A target says what it can do, such as step back, take snapshots or write memory. The screen offers
  only those actions.
- A live address includes its **Address space**. User data is stored as module and offset, because
  addresses change between runs.
- Going back restores a snapshot and runs again, which would lose what the user changed. So the emulator
  remembers each change with its step, and makes it again at the same step. A snapshot after each change was
  simpler, but 10,000 calls to `malloc` and `free` needed 9 GB. With the list they need 0.2 GB.
- The program in Rust (`src/emulator/icicle`) knows nothing about files. It starts with no memory, and packets of ours
  that start with `QGander` add it, and say what is outside of the program: the functions that do not run their own code, the
  results that the user gives, and the input. When it stops, fields of ours say why and how many instructions ran.
  Everything else is standard, so the same client can talk to `gdbserver`.
- What is outside of the program is in Rust too: `malloc`, the most common functions of libc and the system calls. It was in TypeScript before. There, each
  call was a stop and some questions, so a function with many of them was 50 times slower, and a limit was a whole page.
  The state of all this goes back with the program, as its memory does.
- `gdbserver` needs more care than the protocol says. It ends when nobody asked where the program is before it
  describes the registers. It does not go on from a breakpoint of the client, so the client takes the breakpoint
  away for one instruction. With its own input and output, it does not notice that the client is gone, and
  the process stays stopped. So gander says goodbye when it ends. It also loses what arrives while the program runs, so
  each question waits for the program to stop.
- The functions of libc that a program imports run as real code: a [musl](https://musl.libc.org) that we compile
  (`src/emulator/libc`), with the names that programs for glibc use, such as `__printf_chk` and `fopen64`. In 1,363 files
  of Debian, it has almost all that they import of libc. The other ways were worse. To write each function again in
  TypeScript never ends: angr has hundreds of them. To load the real libraries, as Qiling does, needs a copy of the
  system of the program, and most people only have one file. The behavior is the one of musl: `setlocale` gives other
  names, and `strerror` has a few other texts. The user sees a call to it as one instruction.
- A system call stops the program, unless gander knows what it does without a system: writing to the terminal, and
  reading the input that the user gives, and the clock, which counts instructions. The user can give the result of the others.
- gander does the most common functions of libc itself (`src/emulator/icicle/src/libc.rs`), because then it can say which
  access was bad, and it does not wait for the translation of their code. In a static program it also does `malloc`, `calloc`, `realloc` and `free` in the place of the ones of the file, which need a libc that started.
- The program can use exactly the bytes that `malloc` gave, and no address is given twice. So the instruction that goes over the end, or that uses memory after
  `free`, stops the function. A mark after each block, as we had, tells about a write only later, and never about a read.
  Fast code reads 16 bytes at once over the end on purpose. As Valgrind does, we allow it when the address is a
  multiple of the size and some of the bytes are good. The `strlen` of glibc does it at any address, so in a static program the functions
  that the program chooses for the processor (IFUNC) run in our own code.
- Icicle and the descriptions of Ghidra do not have every operation, and some of the ones they have are wrong:
  AVX of 32 bytes was missing, and `long double` read only 8 of its 10 bytes. We add and correct them in our own
  program (`src/emulator/icicle/src/x86`), through Icicle's public interface, and in our copy of the descriptions, where
  everything that we added starts with `gander_`. `tools/instructions` compares about 2,000 kinds of instructions
  with a real processor. A missing one stops the emulator. We offer what we can to Icicle. If they do not take it,
  nothing changes for us, because we do not depend on a fork.
- `cpuid` describes a processor with SSE4.2 and without AVX, so a program that chooses takes functions of 16 bytes,
  which run faster here.
- We ship a Rust program for each system, and the instruction descriptions from Ghidra that Icicle
  needs.
