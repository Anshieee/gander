# Keep user edits apart from analysis results

Each binary has one SQLite file, named by its SHA-256, in
`~/.local/share/gander/`. Names, comments and types from the user are in their own
tables. Analysis results are a cache that a new version of gander may delete and
compute again. The user's work must survive that. The cache is not in this file:
[ADR 0012](0012-the-analysis-is-a-flat-file.md) says where it is.

Every change by the user can be undone.
