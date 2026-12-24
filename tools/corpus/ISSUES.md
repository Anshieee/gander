# Issues that the corpus found

What gander does wrong or does not do yet, with an example of each. The most important ones are first.
Take an issue away in the commit that fixes it, and add its file or its log to the tests.

## Wrong or missing results

### 1. A core dump of Linux before 3.7 has only one call

Linux 3.7 added the note `NT_FILE`, which has the files of the process. Without it gander knows no modules.
We took that note out of a core dump with six calls:

```
with NT_FILE:     sleep < wait_here < main < ? < __libc_start_main < _start
without NT_FILE:  ?
```

gdb finds the files without the note: it reads the list of libraries (`r_debug`) from the memory of the process.
gander can do the same, starting at `AT_PHDR` of the note `NT_AUXV`.

### 2. A crash of the kernel gives no stack

gander reads the line `segfault at 8 ip ...` about a program. It does not read an oops, which is what a `.ko` needs:

```
RIP: 0010:put+0x3/0x10 [mod]
Call Trace:
 do_one_initcall+0x5b/0x320
```

A frame has a name, the distance from its start, its size and the module, and no address.

### 3. Functions of assembly in an object file are not found

Assembly without `.type name, @function` gives symbols of type `NOTYPE`. An object has no entry point, so nothing
leads to that code, and `gander functions` is empty:

```asm
        .globl start
start:  call helper
        ret
```

A global `NOTYPE` symbol in a section with code can be a hint. A label inside a function is also `NOTYPE`, but local.

### 4. `main` is not found when its address is not a multiple of 16

`_start` gives the address to `__libc_start_main`, but gander takes a number for a function only when it is aligned:

```
mov rdi, 0x403893
call __libc_start_main
```

`gcc -O1` does not align functions. Without symbols and `.eh_frame`, gander finds 3 of the 179 functions of
`df_gcc_-O1`, and Ghidra finds 134. The first argument of `__libc_start_main` is always a function. The same is true for
other functions of libc that take one, such as `atexit` and `qsort`, and gander has their types.

The numbers of Ghidra here and below are without symbols and without DWARF, which it would read.

### 5. Functions that nothing calls are not found without `.eh_frame`

`minigzip_gcc17.0.0_O2` has parts of zlib that it does not use: gander finds 69 of 130 functions, and Ghidra 72.
The code that stays between two functions, after the padding, can be a function too.

### 6. A jump from a `.cold` part makes false functions without `.eh_frame`

GCC moves the rare code of a function to `name.cold`, far from the rest. The jumps back go to the middle of the
function, and gander can take each one for a start. In `angr/tests/x86_64/decompiler/lighttpd` that gives 814 wrong
starts, and 58 in Ghidra. With `.eh_frame` there is none.

### 7. Old Go programs without symbols have one function

In `debian-wheezy/usr/bin/gofmt` gander finds 1 of 2430 functions, and Ghidra 1367. The entry point is
`mov eax, 0x41c675; ...; jmp rax`, and gander does not follow a register with a constant. New Go programs reach 98%.
The section `.gopclntab` has the address and the name of each function, also without symbols.

### 8. Valgrind in XML gives no stack

`valgrind --xml=yes` writes `<frame><ip>0x10920D</ip><fn>put</fn>...`, and gander only reads the text.

## Object files

### 9. CREL relocations are not read

`clang -Wa,--allow-experimental-crel,--crel` writes them. gander says so, but `call g` has a wrong target.
The format is still experimental.

### 10. Some relocations are not done

They are the ones of the large code model (25 to 31) and of APX (44, 45, 47 to 50). gander reports them:
`gander did not do some: 1 of type 44`.

### 11. A compressed module must be unpacked first

Distributions have `loop.ko.zst` or `loop.ko.xz`, and gander says `the file format is not known`.
`unzstd loop.ko.zst` makes the file that gander reads.

## Small things

12. The first stack of a gdb log appears twice when the log has `thread apply all bt`: gdb writes the current frame when
   it opens the core dump, and again in its thread.
13. The user cannot say where the `.dwo` files are. gander looks next to the program, and in the folder of the build
    when the program is still inside it.

## What the corpus does not check

We broke the loader in 70 random places, and `check` saw 59 of them (84%). Most of the others change no result.

14. **The rest of the engine.** `engine` only counts functions and finds exceptions. Nothing compares the targets of the
    switches, the types or the variables with what the compiler knows, and we did not break the engine on purpose to see
    if a test notices.
15. **Core dumps.** The repo has one core dump, and the corpus has few. We compared 83 of nine Linux systems with gdb
    by hand (gcc 4.4 to 16). The calls inside libc were only compared on Debian 12, because the others need its files.
16. **Logs that we could not make**: UBSan with a stack, and the list of calls that glibc before 2.26 writes.
17. **Code that no file runs**: eight DWARF tags (`DW_TAG_set_type` and others, see `census/explanations.json`), the count
    in the old hash table, the extended number of the section with names, and a library of a core dump whose first
    segment is not at 0.
18. **Processors and systems**: gander only opens x86-64 ELF, so the corpus has almost nothing else. PE and Mach-O
    need their own files when gander reads them.
