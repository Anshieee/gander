# A project is a folder with the work of the user

Steps 1, 2 and 3 of the plan are done.

A **Project** is a folder that the user makes with `gander project new`. It has what the user cannot compute again:

```
router/
  gander.json     the files of the project, by path and hash, and the options that the commands repeat
  edits.db        the names, comments, marks and declarations for all the files
  recordings/     and other folders, only when there is something to put in them
```

What gander can compute again stays in `~/.cache/gander` ([ADR 0012](0012-the-analysis-is-a-flat-file.md)).

## Why

- Before this, the work was in files named by a hash, in a folder that nobody sees. A copy of the folder has all the work.
- `--libraries` had to be in each command.
- A program that is built again has another hash, so its names and comments were gone.

## Rules

- **Nothing appears without asking.** Without a project, the edits are in `~/.local/share/gander`, as before.
- **gander finds it as git does**: `gander.json` in the current folder or in one above. `--project` says another one. The answer says which project it used.
- **Many programs, and none is the main one.** Inside a project, `httpd` means `rootfs/usr/sbin/httpd`. With two of them, gander shows both and asks for the path.
  A file in the current folder with that name goes first.
- **The files are not copied**, unless `--copy` says so. A path inside the folder is relative. When a file is not there, `gander project add` with its new
  path knows it by its hash.
- **Edits are only for this project.** A name in `libc` does not appear in the others. `project add` copies the edits that the file had, and the old ones stay.
- **A file outside of the project can be read, and not edited.** The error says how to add it, so an agent does not fill the project in silence.
- **A file that changed keeps its old edits.** `gander project update` takes them to the new one only where it is sure: the same symbol, or the same code. It lists
  the others with their candidates. Before that command exists, `project add` takes the new version without the edits. `gander.json` has the hashes of the
  earlier versions, and `edits.db` has their edits.
- **It remembers** `--libraries`, `-I` and `-D`, when they are in `project new` or `project add`. A command adds its own ones to them.
- **A header inside the folder has a relative path**, also in the edits. So the declarations work after the folder moves, and without the compiler.
- **It never has something to run.** A project can come from another person, so `gander.json` and `edits.db` are input that can be damaged or hostile.
- One person and their agents write in it, with the rules of [ADR 0007](0007-user-edits-apart-from-analysis.md).

## Commands

```
gander project new [folder]       makes it
gander project add <file>...      adds files. --copy puts them inside
gander project remove <file>      takes a file out of the list, and keeps its edits
gander project update [file]      takes the edits to the new version of a file
gander project                    the files, and which ones changed or are not there
```

On the screen, `gander` without a file shows the files of the project, and `@` goes to another one. The place of a library that the user gives stays in the
project. A file that is not in it says so, and `a` adds it.

## Plan

1. The debug information in the cache, so that a second command on a large program is fast.
2. `new`, `add` and `remove`, with the edits and the options, for the commands.
3. The screen.
4. `update`. Measure it with programs that were built twice, because a name on the wrong function is worse than none.
5. Questions about all the files, such as who uses `parse_packet`.

## Considered options

- **One SQLite file for all**: easy to copy. But the tables of a large program have hundreds of megabytes, and SQLite is slower than a file for more than about
  [100 KB](https://www.sqlite.org/intern-v-extern-blob.html).
- **One file that opens into many**, as [IDA](https://github.com/nlitsme/idbutil/blob/master/IDB-FORMAT.md) does: after a crash, the parts stay and
  [stop the next start](https://github.com/mandiant/capa/issues/2950).
- **Numbered files**, as [Ghidra](https://github.com/NationalSecurityAgency/ghidra/blob/master/GhidraDocs/GhidraFilesystemStorage.html) has: nobody can read the folder without the tool.
- **A list of commands to run again**, as radare2 had: [Rizin](https://rizin.re/posts/introducing-projects/) says that it gave damaged data without an error.
- **The cache inside the project**: too large to copy, and two projects can use the same `libc`.
- **Edits as text, for git to merge**: only useful with several people. git can keep `edits.db`, but it cannot merge two versions. Each edit says who made it and when, so a
  command could merge them later.
