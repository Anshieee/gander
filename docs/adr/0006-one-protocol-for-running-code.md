---
status: proposed
---

# One protocol for debuggers and emulators

The debugger and the emulator are first class. gander has one client for the GDB
Remote Serial Protocol, written in TypeScript. It talks to `gdbserver` on Linux, to
Icicle for emulation, and to ntoseye for Windows processes and the Windows kernel.
A file, a live process and an emulator offer the same `Memory` interface, so the
views work on all of them.

The status is "proposed" until spikes have tried Icicle and ntoseye. We have read
their code but never run them.

## Considered options

- **Unicorn** for emulation: mature, but GPLv2 and without an easy way to step
  back. It is the second choice.
- **Our own KDNET client** for the Windows kernel: a lot of work that ntoseye has
  already done.

## Consequences

- A target says what it can do, such as step back, take snapshots or write memory.
  The screen offers only those actions.
- A live address includes its **Address space**. User data is stored as module and
  offset, because addresses change between runs.
