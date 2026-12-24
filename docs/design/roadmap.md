# Roadmap

1. **Spikes.** Requests and discovery (done, `spikes/evaluator`), Capstone (done,
   `spikes/instruction-decoding`), Icicle (done, `spikes/emulator`), reading PDB and DWARF (done,
   `spikes/debug-information`), and ntoseye.
2. **First version, one thin slice.** A project with one image, ELF x86-64, DWARF, the listing, the omnibox,
   types for libc, types that spread inside a function, and emulation of one function.
   The command line and its skill for agents are part of it.
3. **Projects with many images**: a click on an import, or on a call of a crash log, goes to the right library
   (done).
4. **Linux debugger**, through `gdbserver` in a virtual machine. Done: steps, breakpoints, registers, the stack and the
   calls of each thread, in the program and its libraries. The memory of the process is below the code. A core dump has
   the same panels. The variables of the program show their value of now, also the local ones of each call. Missing: the
   variables of a library, and those of functions that the compiler copied into another one.
5. **Windows.** PE x86-64, PDB, then processes and the kernel.
6. **Mach-O ARM64**, with the dyld shared cache.

After the first version, work for crashes and manual auditing goes before other new
features. See [Workflows for security research](research-workflows.md).

Later: types between functions, recovery of structs, recognition of library functions
in static binaries, scripts in TypeScript, dSYM, `.gnu_debugdata`, Go metadata, C++
RTTI, Objective-C and Swift.

## Debug information

DWARF and PDB fill one model: functions, types, lines and variables, each with its
origin. A record that we do not understand is kept as raw bytes with its kind. Symbol
downloads are off until the user enables them, because a download tells the server
which binary is open. A PDB is used only when its GUID and age match.

## How we measure types

Compile programs with DWARF, remove the symbols, and compare the inferred types with the
real ones.
