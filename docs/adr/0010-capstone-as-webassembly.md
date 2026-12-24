# Decode instructions with Capstone, as WebAssembly

gander decodes x86-64 and ARM64 with Capstone 5, compiled to WebAssembly together with a small
C function of our own. That function decodes a block of code in one call and writes records of
a fixed size, so JavaScript does not make one call for each instruction.

In `spikes/instruction-decoding`, 10 MB of code took 0.8 s on x86-64 and 2.0 s on ARM64, and the
results matched LLVM.

## Considered options

- **Capstone as a native library**: about the same speed, but it needs a build for each system
  and processor, and a bug in it can crash gander or corrupt its memory. The input is
  untrusted, so that matters.
- **iced-x86**: faster for x86, but it has no ARM64. It can be added later behind the same
  interface if x86 speed becomes a problem.

## Consequences

- Our build compiles WebAssembly. The version of Capstone is fixed, and updates are deliberate.
- The analysis reads records. Text is made only for what is on screen or in an answer.
- Data between functions must not be decoded as code. The **Discovery queue** follows the code
  and does not sweep over a section.
