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
   variables of functions that the compiler copied into another one.
5. **QEMU user mode**, to debug a Linux program without an x86-64 machine. See [QEMU](#qemu).
6. **Windows.** PE x86-64, PDB, then processes and the kernel.
7. **Kernel of Linux**, live, through QEMU system mode. It shares the list of modules and the processors with the
   kernel of Windows. See [QEMU](#qemu).
8. **Mach-O ARM64**, with the dyld shared cache. Finding functions and spreading types work on the operations that the
   decoder gives, so most of that code can stay. These parts only know x86-64: `src/decoder/capstone/decode.c`, the
   registers and the arguments of a call (`values.ts`, `state.ts`, `convention.ts`, `variables.ts`), and the types of
   libc. The tables of a switch often have entries of 1 or 2 bytes on ARM64, and `jumpTable.ts` only takes 4 and 8.

After the first version, work for crashes and manual auditing goes before other new
features. See [Workflows for security research](research-workflows.md).

Before Windows, the [declared types](#declared-types), which are done, and then the [stack frame](#stack-frame).

Later: corrections by hand (a function never returns, a function starts here or does not, and the targets of a jump),
recovery of structs, recognition of library functions
in static binaries, scripts in TypeScript, dSYM, `.gnu_debugdata`, Go metadata, Objective-C and Swift.

Classes of C++ are done for what the compiler writes for `dynamic_cast` and exceptions. Missing: which class an object in a register
is, so that a call through its table has a target, and the names of virtual functions from a base class in another library.

## Declared types

The user or an agent says a type in C, and gander takes it to the other functions.

1. Declare types and functions, and spread them in one binary. Done: [ADR 0003](../adr/0003-types-from-constraints.md) and
   [ADR 0013](../adr/0013-types-in-c-from-a-compiler.md).
2. Import the headers of a library, and show which header each type came from. Done. Missing: names of C++
   do not match.
3. Name a member of a struct from the listing. Done. Missing: members inside a union or inside a member without a name.

## Stack frame

`followValues.ts` already knows how far `rsp` is from its value at the start of the function, on all paths, and which
value is in each place of the stack. Only the types use it. The work, in this order:

1. Compare that distance with the rules of `.eh_frame` in the corpus, at each instruction where the frame address depends
   on `rsp`. This says how often it is wrong or not known.
2. Say where the distance is lost, such as after `alloca`, and where two paths meet with different ones.
3. Give a name to the places of the stack that have no variable in the debug information, such as `var_18`. Look first at
   how IDA, Ghidra and Binary Ninja choose the names and the sizes.
4. Show the frame of a function as a table, and the distance in the listing, also from the command line.
5. Follow the arguments of a call that are on the stack, from the seventh integer one.

A write through a pointer that is not known does not change what gander remembers of the stack, so a value can be old.
Measure how often this gives a wrong type before changing it.

## QEMU

QEMU has a server for the protocol of gdb, so it is one more target of `--debug` and not another engine. Icicle stays
the emulator for one function. A trial on 2026-12-24 with QEMU 8.2 (user) and 11.1 (system) found this work.

**User mode** works: `gander run` and `--debug qemu`. It starts QEMU in a container, and stops a program that runs with a signal,
because QEMU does not look at its connection then. Missing:

- With `host:port`, gander cannot send that signal, so `d` says that the program does not stop, and the next `d` ends it.
- The processes that the program makes with `fork`, on the screen. `gander run` stops in all of them.
- QEMU 8.2 has a bug: it ends when gander asks for the regions of memory. The image of gander has 10.0, which answers.
- Say on the screen that the image is being built. Only the command says it.
- System calls (`-strace`).
- Conditions (`--if`) and functions of libraries on the screen. Only the command has them.
- Stop at `memcpy` and others with many versions in libc. gander has to ask the program which one it uses.
- Programs that start another one with `exec`. The kernel of the container runs it, and not QEMU.
- Send `linksInRoot.c` to QEMU too.
- Variables, `--serve` and `--send` on the screen. Only the command has them.
- Send `oneThread.c` to QEMU, or use the change of upstream when there is one (its issue 2465), and take it away here.
- The address of a `SIGSEGV`. QEMU 10.0 does not give it, and newer ones do.
- Steps back for programs, with `rr replay`, which has the same protocol.

**System mode**, `qemu-system-x86_64 -kernel bzImage -s -S`. The trial only ran the BIOS, so try a real kernel first:

- Open `vmlinux` without `auxv`, and find how far KASLR moved the kernel.
- Show the processors in the place of the threads.
- Find the modules that are loaded, and their addresses.
- Step back when the target offers `ReverseStep`. It worked with a recording (`-icount rr=replay`).

Later: other processors, such as ARM64 and MIPS, when gander can read their code.

## Debug information

DWARF and PDB fill one model: functions, types, lines and variables, each with its
origin. A record that we do not understand is kept as raw bytes with its kind. Symbol
downloads are off until the user enables them, because a download tells the server
which binary is open. A PDB is used only when its GUID and age match.

## How we measure types

Compile programs with DWARF, remove the symbols, and compare the inferred types with the
real ones.
