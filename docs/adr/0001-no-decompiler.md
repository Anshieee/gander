# No decompiler, only small instruction semantics

gander shows disassembly and does not produce C. The analysis still needs to know
what an instruction does: `mov rbx, rax` copies a value, and `[rbx + 8]` reads a
field. It therefore uses a small internal form for data flow and types, and that
form is not shown to the user.

## Considered options

- **No internal form**: enough for a listing, but types cannot follow values.
- **A decompiler**: a very large project, and not what the user wants.

## Consequences

Icicle translates instructions to p-code, and `spikes/emulator` shows that this is good enough for
types: over 99% of real x86-64 and ARM64 code gets a full meaning. Only the
emulator uses it today. The analysis uses the `Operation` that the decoder gives
(`src/decoder/instruction.ts`), so the two can disagree on what an instruction does. An instruction without a known meaning gives
"unknown" values and never a guess.
