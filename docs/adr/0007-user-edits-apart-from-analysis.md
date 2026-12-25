# Keep user edits apart from analysis results

A **Project** has the edits of all its files in one `edits.db` ([ADR 0017](0017-a-project-is-a-folder.md)). Each row has the hash of its file. The rest
of this page is for both. The path is the one of a file without a project.

Each binary has one SQLite file, named by its SHA-256, in
`~/.local/share/gander/`. Names, comments, review marks and declarations in C are in it. Analysis results are a cache that a new version of gander may delete and
compute again. The user's work must survive that. The cache is not in this file:
[ADR 0012](0012-the-analysis-is-a-flat-file.md) says where it is.

Every change by the user can be undone.

## How the file works

The edits are in one table, `edit`, where rows are only added. The last row of an address, or of the name of a type, that is not undone is
the one that counts. To undo is to mark a row, so the history is never lost and there is no second table
that could disagree with the first one.

```
id  editor  kind  address   value        reason                 undone
1   agent   name  0x401a20  parse_chunk  "calls memcpy"         0
2   user    name  0x401a20  read_header                         0        <- this one counts
```

- The user and the agents undo only their own rows. An agent cannot replace what the user said.
- All the edits are in memory while gander runs. 200,000 of them take less than half a second to read.
- Several ganders can write to the same file. Each write takes the lock, reads what the others did,
  and then decides. `PRAGMA data_version` says cheaply whether there is something new.
- The journal is the normal one and not WAL, so the work of the user is one file that can be copied.
- A gander does not touch a file that a newer one wrote.
- A second table, `compiled`, has what the compiler made from the declarations
  ([ADR 0013](0013-types-in-c-from-a-compiler.md)). It is not the work of the user, but without it a computer that has no compiler could not
  show their types. The types that gander deduces from them are never in the file.
