# Issues that the corpus found

What gander does wrong or does not do yet, with an example of each. The most important ones are first.
Take an issue away in the commit that fixes it, and add its file or its log to the tests.

## Wrong or missing results

### 23. Types do not go from one function to another

Without debug information, only the functions of libc have types, and gander deduces the type of 418 of the 42208 pointers
that `types` measures (1%). With the types of the functions and of the global variables it is 37098 (88%).

```c
struct tm *t = localtime(&now);
print_date(t);   // inside print_date, gander does not know that t is a struct tm *
```

ADR 0003 says that each function publishes a signature, and the roadmap has this step under "Later". Decide first:

- The direction. A signature comes from what the function does inside. Here only the caller knows the type, so the types
  of the arguments must also go from the callers to the function. ADR 0003 does not say how.
- What to do when two callers disagree, as for a function that takes a `void *`. ADR 0003 applies a generic function
  anew at each call.
- What IDA and Ghidra do. We did not look yet.

`types` says how many types a change wins, and how many are wrong.

### 7. Programs of Go 1.0 and 1.1 have no names without symbols

Since Go 1.2, `.gopclntab` has the address and the name of each function, and gander reads it. Before, that section only
has lines. In `debian-wheezy/usr/bin/gofmt` (Go 1.0) gander finds 2428 of the 2430 functions, but not their names.
The section `.gosymtab` of these programs has them, and `strip` keeps it.

### 8. Valgrind in XML gives no stack

`valgrind --xml=yes` writes `<frame><ip>0x10920D</ip><fn>put</fn>...`, and gander only reads the text.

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

### 24. One large function of `0pack` is cut into pieces without `.eh_frame`

`LIEF::DEX::File::dex2dex_json_info` in `rizin/elf/0pack` has many false starts inside. There were 6 more when gander
learned to follow more switches (202 to 208 in the file). They are in code that something jumps to. We did not look for
the cause.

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
    Of the 222 types that are different with the types of the functions, we only looked at the most frequent ones.
15. **Core dumps.** The repo has one core dump, and the corpus has few. We compared 83 of nine Linux systems with gdb
    by hand (gcc 4.4 to 16). The calls inside libc were only compared on Debian 12, because the others need its files.
16. **Logs that we did not make**: KASAN and lockdep of the kernel, UBSan with a stack, and the list of calls that glibc before 2.26 writes.
17. **Code that no file runs**: eight DWARF tags (`DW_TAG_set_type` and others, see `census/explanations.json`), the count
    in the old hash table, the extended number of the section with names, and a library of a core dump whose first
    segment is not at 0.
18. **Processors and systems**: gander only opens x86-64 ELF, so the corpus has almost nothing else. PE and Mach-O
    need their own files when gander reads them.
