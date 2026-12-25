# A project holds many images, and imports link them

A **Project** is a set of **Images** that belong together, such as a program and its
libraries. A click on a call to an import goes to the function in the right library.
To make that possible, every place in the engine is a pair, from the first version:

```ts
interface Location { path: string; address: Address }
```

An address alone means nothing in a project, because two images often use the same
one. Adding the image later would change every fact, request and view.

An **Import link** is a fact with its own type:

```ts
type ImportLink =
  | { kind: "linked"; target: Location }
  | { kind: "noAddress"; path: string }                       // a thread variable
  | { kind: "libraryNotFound"; libraries: readonly string[] } // it can be in any of them
  | { kind: "ambiguous"; library: string; candidates: readonly string[] }
  | { kind: "exportNotFound" };
```

A click on `libraryNotFound` asks where the library is, and the project remembers the answer.

## Rules

- A single file opens in a temporary project, so there is only one way of working.
- Opening a program lists the libraries it needs. It analyzes them only when the user
  adds one or follows an import.
- Links follow the rules of each platform: two-level names and re-exports on macOS,
  symbol versions on Linux, forwarders and API sets on Windows.
- A project that the user makes keeps its images and their edits in its folder ([ADR 0017](0017-a-project-is-a-folder.md)). In a temporary one,
  user edits stay with the binary ([ADR 0007](0007-user-edits-apart-from-analysis.md)), so a name in `libc` appears in all the others.
- macOS keeps most system libraries in the dyld shared cache, not in separate files. A
  loader must be able to take an image out of the cache.
- Memory needs a limit for the whole project. The spike kept 544 MB for one large binary.

## Considered options

- **One window for each binary**: simple, but a click cannot follow an import.
- **One address space with every image at its own base**: addresses then depend on what is
  loaded, and would not match other tools.
