# Types in C are read by a compiler

The user and the agents declare types in C, and gander runs a compiler to read them. The compiler writes an object file
with DWARF, and the loader that reads the debug information of any program reads it too. So gander has no parser of C, and
a declared type is the same kind of type as all the others.

```sh
gander declare ./a.out "struct conn { int fd; char *buf; };"
gander declare ./a.out 0x401a20 "int parse(struct conn *c)"
```

## Rules

- **`zig cc` is the default**, because it brings the headers of libc for Linux on any system. `GANDER_CC` names another
  clang. It must be a clang, because its syntax tree says where each declaration of a text starts and ends.
- **The text in C is what the user wrote, and it stays.** The object file is kept next to it, in the file of the user
  ([ADR 0007](0007-user-edits-apart-from-analysis.md)). Only a new declaration needs the compiler, so a computer without
  it still shows the declared types.
- **All the declarations are compiled together**, and nothing is written when they do not compile. The user sees the
  errors of the compiler.
- **A function is compiled with an empty body**, because a compiler does not describe one that is only announced. Its name there is its
  address, such as `gander_401a20`, so two functions can have the same name.
- **Only `#include` is kept from the preprocessor.** A `#define` in a text is an error.

## Considered options

- **Our own parser of C**: small for `struct conn { int fd; }`, and very large for the headers of a real library.
- **libclang**: a large library for each system. IDA has one inside. We run a program that the user already has or can install.
- **Tree-sitter**: it gives a syntax tree, but no sizes, offsets or macros.

## Consequences

- A text in C can include any file that the user can read, so a declaration of an agent can too. The compiler does not run
  what it compiles.
- The types are the ones of Linux x86-64. Windows needs another target.
