# Projects

[ADR 0008](../adr/0008-projects-with-many-images.md) has the reasons for the model.

- **Opening.** `gander ./a.out` opens a temporary project. It is saved when the user
  names it or adds another binary.
- **What is saved.** The path and hash of each binary, never a copy. If a file changed
  on disk, gander says so and does not mix old data with the new file.
- **Finding libraries.** Each project has its own search folders, such as the root of a
  firmware image. gander never silently uses a library from the computer it runs on for a
  binary from another system. With two candidates, it asks. The folder of the program is
  searched too, but not the folders in it. A symbolic link never leaves its search folder:
  in a firmware image, `/lib/libc.so.6` means the one of the image.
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
- **Versions.** A project can hold two versions of the same binary.
