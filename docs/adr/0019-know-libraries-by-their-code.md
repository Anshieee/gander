# Know the functions of libraries by their code and by what they use

A static program without symbols is mostly code of its libraries. gander makes a file for each library from its archive (`libc.a`), and looks for
its functions in the program:

```
call     0x44b0a0      ->      call     strcpy        dest = &var_68
```

For each function, the file has the hash of its first 32 bytes, the hash of all its bytes without the ones that a linker changes, and where those go:
"at byte 14, a call to `malloc`". No byte of the library is in it.

- **The bytes say what a function can be**, and what it uses decides. All that it uses must agree with what is known. This tells apart two functions with the same bytes.
- **A function of 32 bytes or more is sure alone.** A shorter one also needs something known that it uses, or known functions of the same library around it.
- **A known function names what it calls and reads**, also when the called one has other bytes. This gives names to `main`, to variables, and to functions of a version that gander does not have.
- **A library is in a program once.** When one function is in two places, neither has the name.
- **A library is there when 5 of its functions have others of it around them, in the same order**: the linker copies whole objects. Without that, they are code that looks the same.
- **A template or an inline function of C++ is no proof.** The compiler puts it in each program that uses it, and it can be the same for another type. It has a name only in a row of functions of the library, or when a known one uses it.
- **In doubt there is no name.** A wrong name costs more than none.

The names go after the ones of the user and the file. `function` says the library, its version, and whether the bytes or a caller gave the name.

## The libraries

About 5,000 packages of Debian, Ubuntu, Alpine, Fedora, Arch, CentOS, Rocky, Bootlin and Rust are the source
([how](../../tools/known-libraries/README.md)). They are in the repository, so gander works without network. `gander learn libfoo.a` adds one for the user, for all programs.

An index has the hashes of the first bytes. gander reads only the libraries that share enough of them with the program, takes the version with most of
the code, and then the one with most of what is left. A program with a version that gander does not have gets the parts that did not change.

## What we measured

35 programs without symbols, against their own symbols (`tools/known-libraries/check.ts`): 129,377 functions have the right name, and 14 names are not the same.
Most of the 14 are functions with another name in another version, or a destructor that is the same in two classes.

| Program | Functions with their name | Not the same |
|---|---|---|
| OpenSSL, SQLite and libc in one static program, 5 systems | 95% to 96% of all | 1 |
| 8 static challenges of CTFs from 2016 to 2019 | 81% to 98% of all in seven, 25% in one with a glibc that gander does not have | 2 |
| `gpgv-static` of Debian 13 | 3,894 of 5,117. The others are mostly its own | 0 |
| `dar_static` of Debian 13, in C++ | 8,547 of 14,989 | 2 |
| `tripwire` of Debian 13, with C++ and no library inside | none, as it has to be | 0 |

It takes 0.1 to 0.4 s for a small program and 1 to 6 s for one with 15,000 functions. gander saves the result of a large one.

## Considered options

- **FLIRT of IDA, and the same format in rizin and Binary Ninja**: a pattern of the first 32 bytes and a checksum. It does not use what a function calls, so many functions share one entry,
  and the user has to choose the right file. gander chooses it alone.
- **Function ID of Ghidra**: a hash of the instructions, and the names of parents and children give points. gander asks that all of them agree, and does not add points. Its
  databases are for a few compilers of Windows.
- **Names from a similarity of the code** (BinDiff, embeddings): they find functions that changed, but some names are wrong, and nothing says which ones. A name that comes from a known caller is the only one
  of this kind that gander gives.
- **Ask a server** (Lumina): the names come from other users, and the program of the user goes out.
- **Use the order of the functions to fill the holes between two known ones**: it gave wrong names when the version was another one.

## Consequences

- Only ELF for x86-64 is there. Each library says its processor, and only `objectParts.ts` and `program.ts` know the relocations of x86-64. The files of
  another platform go to the same shelf.
- A program with link-time optimization or built from the source of the library with other options has other bytes, and few names.
