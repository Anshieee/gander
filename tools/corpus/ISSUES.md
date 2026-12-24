# Issues that the corpus found

What gander does wrong or does not do yet, with an example of each. The most important ones are first.
Take an issue away in the commit that fixes it, and add its file or its log to the tests.

## Wrong or missing results

### 4. A function that is not aligned is not found when its address is only a number

gander takes a number for a function only when it is a multiple of 16, and `gcc -O1` does not align functions:

```
mov edi, 0x40573e
call atexit
```

gander knows that `main` is an argument of `__libc_start_main`, but not the arguments of `atexit`, `qsort` and others.
Without symbols and `.eh_frame`, it finds 106 of the 179 functions of `df_gcc_-O1`, and Ghidra finds 134.
The types of libc say which arguments are functions.

The numbers of Ghidra here and below are without symbols and without DWARF, which it would read.

### 5. Functions that nothing calls are not found without `.eh_frame`

`minigzip_gcc17.0.0_O2` has parts of zlib that it does not use: gander finds 69 of 130 functions, and Ghidra 72.
The code that stays between two functions, after the padding, can be a function too.

### 6. A jump from a `.cold` part makes false functions without `.eh_frame`

GCC moves the rare code of a function to `name.cold`, far from the rest. The jumps back go to the middle of the
function, and gander can take each one for a start. In `angr/tests/x86_64/decompiler/lighttpd` that gives 814 wrong
starts, and 58 in Ghidra. With `.eh_frame` there is none.

### 7. Programs of Go 1.0 and 1.1 lose most functions without symbols

Since Go 1.2, `.gopclntab` has the address and the name of each function, and gander reads it. Before, that section only
has lines. In `debian-wheezy/usr/bin/gofmt` (Go 1.0) gander finds 237 of 2430 functions, and Ghidra 1367.
The section `.gosymtab` of these programs has the names, and `strip` keeps it.

### 8. Valgrind in XML gives no stack

`valgrind --xml=yes` writes `<frame><ip>0x10920D</ip><fn>put</fn>...`, and gander only reads the text.

### 19. A function of the program that never returns is not known

gander knows that `exit` never returns, but not that a function of the program that ends with `exit` or `longjmp` does
the same. It follows the code after the call, which can be the next function or a place that needs other values:

```
call tcc_error        ; never returns
mov rax, [rsp+0x30]   ; a real path also gets here, with the address of a table in r14
```

In tcc, gander reaches a switch that uses `r14` this way first, and loses it. 13 of the 18 switches that `switches` reports
are in tcc. We looked at the code of three, and all have this cause. IDA and Ghidra find these functions.

### 20. The code that runs after an exception has few types

gander does not keep which calls lead to each `catch` or destructor, so it knows nothing about the registers there.
In `rizin/elf/libstdc++.so.6` that is most of the 294 pointers that lost their type when gander stopped following the
code after `__stack_chk_fail`, which had given wrong types too. The table `.gcc_except_table` says which calls they are.

### 21. A value from two paths can have the type of only one

When a register has an `int *` on one path and something unknown on the other, gander says `int *`. Without that rule,
the measurement of `types` goes from 231 to 201 wrong types, but 3051 of 37323 pointers lose theirs, so we keep it.
gander could show that it is not sure.

### 22. The table of a switch without a check can be too long

When the compiler knows that the index is valid, the program does not compare it. gander then ends the table at the next
data that the code uses, and takes a few entries of something else. It is 5 of the 6225 switches of `switches`, all of
clang. The switch says `inferred` when this can happen.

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

14. **The rest of the engine.** `types` only looks at pointers that the code uses, and nothing compares the places of the
    local variables with another tool. We did not break the engine on purpose to see if a test notices.
15. **Core dumps.** The repo has one core dump, and the corpus has few. We compared 83 of nine Linux systems with gdb
    by hand (gcc 4.4 to 16). The calls inside libc were only compared on Debian 12, because the others need its files.
16. **Logs that we did not make**: KASAN and lockdep of the kernel, UBSan with a stack, and the list of calls that glibc before 2.26 writes.
17. **Code that no file runs**: eight DWARF tags (`DW_TAG_set_type` and others, see `census/explanations.json`), the count
    in the old hash table, the extended number of the section with names, and a library of a core dump whose first
    segment is not at 0.
18. **Processors and systems**: gander only opens x86-64 ELF, so the corpus has almost nothing else. PE and Mach-O
    need their own files when gander reads them.
