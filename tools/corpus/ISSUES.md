# Issues that the corpus found

What gander does wrong or does not do yet, with an example of each. The most important ones are first.
Take an issue away in the commit that fixes it, and add its file or its log to the tests.

## Wrong or missing results

### 4. The use of a function that is not aligned is not shown when its address is only a number

gander takes a number for the address of a function only when it is a multiple of 16, and `gcc -O1` does not align functions:

```
mov edi, 0x40573e
call atexit
```

gander finds the function at `0x40573e` of `df_gcc_-O1`, but `usedBy` is empty. The types of libc say which arguments are functions.

### 7. Programs of Go 1.0 and 1.1 have no names without symbols

Since Go 1.2, `.gopclntab` has the address and the name of each function, and gander reads it. Before, that section only
has lines. In `debian-wheezy/usr/bin/gofmt` (Go 1.0) gander finds 2428 of the 2430 functions, but not their names.
The section `.gosymtab` of these programs has them, and `strip` keeps it.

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
16. **Logs that we did not make**: KASAN and lockdep of the kernel, UBSan with a stack, and the list of calls that glibc before 2.26 writes.
17. **Code that no file runs**: eight DWARF tags (`DW_TAG_set_type` and others, see `census/explanations.json`), the count
    in the old hash table, the extended number of the section with names, and a library of a core dump whose first
    segment is not at 0.
18. **Processors and systems**: gander only opens x86-64 ELF, so the corpus has almost nothing else. PE and Mach-O
    need their own files when gander reads them.
