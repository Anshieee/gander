# Files and folders

- **A file has one job**, and its name says it: `loadCommands.ts`, not `utils.ts`.
- **A file has at most 300 lines.** Most should have fewer than 150.
  `tests/structure/file-size.test.ts` checks the limit. Split a file by what its
  parts do. Do not cut it at an arbitrary line.
- **Folders show the design.** Someone who reads only the folder names should
  understand what gander is made of.
- **A type lives with the code that owns it.** There is no global `types.ts`. When
  several files in a folder share types, they go in a file named for the thing,
  such as `image/mapping.ts`.
- **Each folder has a small public surface.** Other folders import its `index.ts`,
  which lists names and holds no logic.
- **A folder exists when it has something in it.** Do not add empty layers.
- **Generated tables and long data** are not code. They go in data files.
- **A test sits next to its file**: `uleb.ts` and `uleb.test.ts`. Tests for the
  whole repo go in `tests/`.

An example of the shape we want for one loader:

```
src/loaders/
  index.ts
  image/            the model every format fills in
    mapping.ts
    section.ts
    symbol.ts
  coverage/         what each byte of the file means
  macho/
    index.ts
    header.ts
    commands/       one file for each family of load commands
      segment.ts
      symtab.ts
      dyldInfo.ts
    fixups/
```
