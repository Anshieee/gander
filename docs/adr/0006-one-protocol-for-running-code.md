---
status: proposed
---

# One protocol for debuggers and emulators

The debugger and the emulator are first class. gander has one client for the GDB Remote Serial
Protocol, written in TypeScript. It talks to `gdbserver` on Linux, to ntoseye for Windows processes
and the Windows kernel, and to **our own small Rust program that uses Icicle as a library**. A file,
a live process and an emulator offer the same `Memory` interface, so the views work on all of them.

Icicle passed its spike (`spikes/emulator`) on x86-64. The status is "proposed" until ntoseye has
also been tried.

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
- After the user changes memory or a register in the emulator, we save a snapshot. Going back would
  lose the change otherwise.
- Icicle does not implement every operation. A missing one stops the emulator, and never gives a wrong
  result. We add those we need in our own program, through Icicle's public interface, and test them
  against a real processor. Then we offer them to Icicle. If they are not accepted, nothing changes for
  us, because we do not depend on a fork.
- We ship a Rust program for each system, and the instruction descriptions from Ghidra that Icicle
  needs.
