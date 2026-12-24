# The types of libc

`src/engine/signatures/libc-x86_64.elf` has the functions and the types of glibc, as debug information.
gander reads it with the same code as any program with DWARF, and uses it for the imports of a program that
has no debug information of its own:

```
call     recv      ->      ssize_t recv(int fd, void *buf, size_t n, int flags)
```

To make it again, with zig 0.17:

```sh
bun tools/libc-types/build.ts src/engine/signatures/libc-x86_64.elf
```

`build.ts` asks clang for the functions of `headers.h`, writes a body that does nothing for each one, and
compiles that. The names of the parameters come from the headers of glibc that zig has. `compiler.h` has the
functions that no header announces, such as `__memcpy_chk`.

Only the declarations of the headers are used, and no code of glibc.
