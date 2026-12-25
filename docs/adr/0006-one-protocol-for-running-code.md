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
- The program in Rust (`src/emulator/icicle`) knows nothing about files or libraries. It starts with no memory, and
  two packets of ours, `QGander.map` and `QGander.unmap`, add it and take it away. When it stops, fields of
  ours say why and how many instructions ran. Everything else is standard, so the same client can talk to `gdbserver`.
- `gdbserver` needs more care than the protocol says. It ends when nobody asked where the program is before it
  describes the registers. It does not go on from a breakpoint of the client, so the client takes the breakpoint
  away for one instruction. With its own input and output, it does not notice that the client is gone, and
  the process stays stopped. So gander says goodbye when it ends. It also loses what arrives while the program runs, so
  each question waits for the program to stop.
- gander does the work of the common functions of libc itself (`src/engine/emulation/libc.ts`). In a static program it also does `malloc`, `calloc`, `realloc` and `free` in the place of the ones of the file, which need a libc that started. `malloc` gives memory
  in its own pages, so going over the end or using memory after `free` stops the function.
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
