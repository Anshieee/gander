# Keep the analysis in a flat file, and not in SQLite

The analysis of a file goes to `~/.cache/gander/<SHA-256>.analysis`: a small header and then a few arrays
of integers, as they are in memory. gander opens it with `mmap`. The work of the user stays in SQLite
([ADR 0007](0007-user-edits-apart-from-analysis.md)), in another folder.

## Why

The two kinds of data have nothing in common. The user has thousands of small edits that cannot be lost.
The analysis has millions of integers that are written once, are always read by position, and can be
computed again. We measured 10 million references, which is what a program such as `chrome.dll` can have:

| | write | open |
|---|---|---|
| flat file | 48 ms | 0.1 ms |
| SQLite, 64 KB blobs | 50 ms | 15 ms |
| SQLite, one row for each reference | 4 s | nothing, and each query is slower |

With the file, a program of 122 MB with 121,488 functions opens with all its functions and uses in
0.2 seconds. The analysis takes 21 seconds. The file has 12 MB.

It is small because it has only what is slow to find: where functions start, what code was reached, and
who uses what. The instructions, the blocks and the calls of a function come from its code again, when
somebody looks at it.

## Rules

- The name has the hash of the file, so an analysis is never used for a file that changed.
- `ANALYSIS_VERSION` changes when the analysis finds something else. A test fails when somebody forgets it.
- The user can delete the folder at any time.
- gander writes a new file and then renames it, because another gander can have the old one open.
- Less than 1 MB of code has no file, because its analysis takes less than half a second.

## Considered options

- **One SQLite file for everything**, as Binary Ninja does: to delete an old analysis is slow, and the file
  of the user grows with data that is not theirs.
- **Keeping all the results**, such as the blocks: many times larger, and slower to read than to compute.
