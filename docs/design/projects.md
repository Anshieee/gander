# Projects

[ADR 0008](../adr/0008-projects-with-many-images.md) has the reasons for the model. This page says what gander does now.
[ADR 0017](../adr/0017-a-project-is-a-folder.md) says what a project is.

- **With a project.** `gander project new` makes a folder a project, and `gander project add` gives it files. The commands and the screen
  then use its edits and its libraries, and know its files by name.
- **Its files on the screen.** `gander` without a file shows them, and `@` in the omnibox goes to another one. That file is then the program:
  `ctrl+d` runs it, and its imports go to its own libraries. `Esc` goes back to the file before.
- **A file outside of it** says so at the bottom. `a` adds it with the edits that it had, or takes the new version of a file that changed and moves the edits to it.
- **A new build.** `gander project update` takes the new version and moves the edits to it where the place is sure. It lists the others, with where to look,
  and `gander project` says how many still wait. On the screen, `a` does the same in another
  thread. Then a list shows the others, which `?` opens again: `Enter` goes to a candidate, `n` gives it the old name, and `a` moves the rest. A file that opens and still misses some says how many.
  `ctrl+x` in the list, or `gander project discard`, gives up on one. It stays in its version, and `gander project restore` takes it back.
- **Questions about all its files.** `gander uses . parse_packet` finds the calls in all of them, also through imports. A folder in the place of the file means
  the files there. The files of a project are libraries of each other. On the screen, `u` finds the uses of the thing in the centre, one file after another. It
  starts from the address, so two versions of `memcpy` are not mixed. A click on a use, or `]`, goes to its file.
  The list has the new names after an edit in a file that is open.
- **Libraries.** When gander asks where a library is, the folder or the file of the answer stays in the project if the library was there.

Without one, gander uses a temporary project:

- **Opening.** `gander ./a.out` opens a temporary project. It is saved when the user
  opens a library or says where the libraries are, and `gander ./a.out` opens it again.
- **What is saved.** The path and hash of each binary and the search folders, never a copy, in
  `~/.local/share/gander/projects`. If a file changed
  on disk, gander says so and does not mix old data with the new file.
For both:

- **Following an import.** A click on it opens its library at the function, and `Esc` goes
  back to the program. When gander does not find the library, it asks for its folder or
  file. `gander a.out --libraries ./rootfs` gives the folder from the start.
- **A crash in a library.** A click on a call of a crash log that is in another file opens
  that file. It must have the build ID of the log, when the log has one.
- **Memory.** Each open file has its own engine in its own thread. When gander uses more
  than 2 GB, a new file closes the one that was on the screen the longest time ago. It
  opens again when the user goes back to it.
- **Finding libraries.** Each project has its own search folders, such as the root of a
  firmware image. gander never silently uses a library from the computer it runs on for a
  binary from another system. With two candidates, it asks. The folder of the program is
  searched too, but not the folders in it. A symbolic link never leaves its search folder:
  in a firmware image, `/lib/libc.so.6` means the one of the image.
- **Libraries of a process.** While a process runs, a library that is not in those folders comes from the
  computer of the process. It must have the build ID that the process has in memory. It is kept in `~/.cache/gander/libraries`.
- **Which library has an import.** gander follows glibc: the program and its libraries,
  first those that the program names and then those that they name, and the first one that
  has the name with its version. A library that is not found does not stop the search, so a
  name that is also in that library can go to a later one.
- **Types between images.** What we infer inside an analyzed library improves the types of
  its callers. It has the origin "inferred", so it is below every other origin except an
  observed run.
- **Running code.** Modules of a process are matched to images by build ID, UUID or GUID,
  and not only by name. A module that is not in the project is listed and can be added with
  a click.
- **Versions.** A project has one version of each file, and a small copy of the earlier ones for `update`. Two versions at two paths are two files.
