# Loaders account for every byte, and libraries do not define the formats

Each loader reports the **Coverage** of the whole file. Unknown ranges are visible
on screen and in the command line output. Libraries such as LIEF, `gimli` or
`ms-pdb` can help or serve as a comparison, but what they support is not the limit
of what we decode. The sources are the official headers, the code of dyld, ld64,
LLVM and glibc, and the files themselves.

This started with a survey of 3617 Mach-O images in macOS system folders. The only
nonzero bytes that nothing explained belonged to `LC_LAZY_LOAD_DYLIB_INFO` (0x3a).
It names libraries and functions that a program loads later, so a tool that skips
it misses imports. We did not find it in the definitions of `object`, `goblin` or
CLE.

## Consequences

- "Recognized" is not "decoded". The two are always counted apart.
- A collection of varied binaries runs in the tests, and a loss of coverage fails.
  Files we may not redistribute are stored as a hash and an origin.
  It is in [tools/corpus](../../tools/corpus/README.md).
- A library that drops records it does not know must be extended or replaced.
- Full decoding is a continuing goal and does not block a release. What reveals
  code, imports, names or types comes first.
