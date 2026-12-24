# Projects

[ADR 0008](../adr/0008-projects-with-many-images.md) has the reasons for the model.

- **Opening.** `gander ./a.out` opens a temporary project. It is saved when the user
  names it or adds another binary.
- **What is saved.** The path and hash of each binary, never a copy. If a file changed
  on disk, gander says so and does not mix old data with the new file.
- **Finding libraries.** Each project has its own search folders, such as the root of a
  firmware image. gander never silently uses a library from the computer it runs on for a
  binary from another system. With two candidates, it asks.
- **Types between images.** What we infer inside an analyzed library improves the types of
  its callers. It has the origin "inferred", so it is below every other origin except an
  observed run.
- **Running code.** Modules of a process are matched to images by build ID, UUID or GUID,
  and not only by name. A module that is not in the project is listed and can be added with
  a click.
- **Versions.** A project can hold two versions of the same binary.
