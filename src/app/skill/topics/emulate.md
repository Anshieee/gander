# Check an idea by running one function

`emulate` runs one function in an emulator. It never touches the system, so it needs no permission.

```sh
gander emulate ./a.out session --returns getpid=5     # what a function or a system call gives back, without running it
gander emulate ./a.out read_name --stdin input.txt     # what it reads from stdin
gander emulate ./a.out parse_option '{u32:2 text:size {u8:1 zeros:64}}'     # a struct with addresses
gander emulate ./a.out next_token --set position=3 --set 0x4020=text:hello    # global variables
```

An argument is a number, `text:...`, `bytes:<hex>`, `zeros:<size>`, `file:<path>` (`textfile:` puts a zero after it) or a name in the file. A number is never an address: `.data+0x40` is one. Put `--`
before negative numbers, and the options before the `--`.
A struct is `'{...}'` with its members, each one where C puts it: `u8:`, `u16:`, `u32:` and `u64:` with a number, `skip:12` for 12 bytes of zeros,
and any argument, which has 8 bytes. `text:`, `zeros:`, a name and another `{...}` give an address there, and `*(argument 1+0x8)` is the memory at the address in the member at 8. The function can use exactly the bytes of an argument or of what `malloc` gave: one byte before or after them
stops it at that instruction, and so does memory after `free`. gander does not see one member of a struct written over another: compare
the offsets that changed with the members. The answer has only the parts of an argument that changed, such as
`argument 1+0x48`. In a static program, `strlen` and others choose the best code for the processor: `emulate` runs the chosen one.
The functions of libc that it imports run too, with the code of musl, and `output` has what the program prints.
gander also does the `malloc`, `calloc`, `realloc` and `free` of the file itself, except when you emulate one of them. The constructors
of the file run before the function, and `constructors` says which ones could not finish. The clock starts in 2026, and each instruction takes a nanosecond.
The answer says why the function stopped:

- `it returned`, with the result and what it changed.
- `it reads 0x0, and it cannot`: a bad access, and `where` says where.
- `it writes argument 1+0x40, and argument 1 has 64 bytes`: it goes over the end.
- `it reads 0x7f8000000025 (malloc), right after the 5 bytes that malloc gave`: the same for memory of `malloc`.
- `free gets 0x7f8000000020 (malloc), which is free already`: the program frees it twice.
- `memset uses more memory than the emulator gives`: more than 200 MB. Often a size is wrong.
- `it uses the import _rtld_global_ro`: data of another library, which is not here.
- `it calls the import EVP_sha256`: a function of a library that is not libc. Give its result with `--returns`.
  The function then only gets the number: an import that also writes memory did not write it.
- `it calls the import abort`, `exit` or `__chk_fail`: the program ends itself. `__chk_fail` is a write over the end that the compiler checks.
- `fopen calls open("notes.txt", 0x8000) of the system`: `fopen` is what the function called. Give the result of the system call:
  `--returns open=-2` says that there is no such file, and `--returns open=0 --stdin notes.txt` gives it your file.
- `it stops itself`: an instruction such as `ud2` or `int3`, which compilers put where the code must never get.
- `it was stopped while it ran`: the time of `--seconds` ended.
- `the emulator does not know this instruction`: most of AVX-512.

A bad access with arguments that no caller gives is not a bug in the program. Look at the callers
before you call it one.
