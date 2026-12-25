# The libraries that gander knows

`src/engine/known/libraries` has one file for each version of a library. gander uses them to name the functions of static programs
([ADR 0019](../../docs/adr/0019-know-libraries-by-their-code.md)). The files have hashes, names and sizes, and no code of the libraries.

To make them again, which takes about two hours, 10 GB of memory and 1 GB of disk:

```sh
bun tools/known-libraries/list.ts sources.jsonl          # which packages there are now
bun tools/known-libraries/build.ts sources.jsonl all     # downloads each one, learns it and deletes it. It goes on where it stopped
bun tools/known-libraries/choose.ts all src/engine/known/libraries    # without the versions that have nothing new
```

- To add a library, write its packages in `packages.ts`. To add a system, write how to list its packages in `sources.ts`.
- When `LIBRARY_VERSION` changes, all the files have to be made again.
- `check.ts` compares the names with the real ones. Its files are a program without symbols and the same one with them, or its `.debug`:

```sh
bun tools/known-libraries/check.ts ./busybox:./busybox.debug
```

Packages of Debian are a good source: `busybox-static` has the program, and `busybox-static-dbgsym` the names.
