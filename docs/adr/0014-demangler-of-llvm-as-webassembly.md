# Read the names of C++ and Rust with the demangler of LLVM, as WebAssembly

Symbols of C++ and Rust have names such as `_ZNK5Shape4areaEv`. gander shows `Shape::area`. It reads them with the
demangler of LLVM 21, compiled to WebAssembly together with a small C++ file of our own. That file reads many names in one
call, and adds what LLVM leaves out: the old names of Rust, and endings such as `.cold`.

In 1,567 files, it read 144,441 of 144,880 names in 0.2 s.

A second function of that file splits a name into its class and its parameters, which are a source of types ([ADR 0003](0003-types-from-constraints.md)).

## Considered options

- **The demangler of GNU** (`c++filt`): its code has the licenses of GNU, which gander does not copy. It also changes some endings, and it could not read 342 names that
  LLVM reads. LLVM could not read 223 that GNU reads: some had a version at the end, which our file now takes off.
- **Libraries of Rust** (`cpp_demangle`, `rustc-demangle`): two libraries with two builds, for what LLVM has in one folder.
- **A demangler of our own in TypeScript**: the grammar of C++ is large, and this is a solved problem.

IDA, Ghidra and Binary Ninja also show the readable name and keep the one of the file. Ghidra gives a `.cold` part the name of
the whole function, and gander does not.

## Consequences

- LLVM also reads the names of Microsoft, in one more file of the same folder, for when gander opens files of Windows.
- The names are untrusted. One can be made to need all the stack or gigabytes of text. WebAssembly stops then, and gander
  reads the others again without that one, which stays as it is in the file.
- Two functions with other parameters have the same readable name. The name of the symbol tells them apart.
