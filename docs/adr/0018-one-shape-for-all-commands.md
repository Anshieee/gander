# All commands have one shape

An agent or a person that knows one command can guess the next one. A new command follows these rules, and does not add
another way to say the same thing.

```
gander <command> <file> [what] [options]
gander code ./a.out parse+0x12 --limit 100
gander comment ./a.out parse+0x12 "the length is not checked"
gander comment ./a.out parse+0x12 --remove
```

## The question

- **The command declares its words and its options**, and the help, the checks and the messages come from there. What it does not
  use is an error that says what to write, and never ignored: `functions --at main` would look like an answer about `main`.
- **A name in plural is a list, and in singular it is about one thing**: `types` and `type`, `comments` and `comment`.
- **A place is text with one meaning in all commands**: a name, `0x401a20`, `main+0x12` or `.data`. `Names.find` owns it. A number is
  decimal without `0x`.
- **A folder in the place of the file means all the files of the project there**, and each row says its file: `gander strings . password`. Only commands about a
  whole file and `uses` have it, and none that writes.
- **`--limit` and `--skip` are the only way to ask for less or more of an answer.** No command has a count of its own. `bytes` has
  a size, because it says how large the thing is.
- **`--remove` takes away what the same command writes.** A command never deletes because a word is missing.
- **`--reason` says why**, in all the commands that write.
- **What starts with a word and `:` is another kind of the same thing**: `--at syscall:write`, `--set name=text:hello`. A new kind of stop is a new word
  for `--at`, such as `write:0x4c5010:8`, and not a new option.
- `run` only has what needs the program alive. Other questions go to its recording.

## The answer

- **JSON is always `{ answer, more, project, diagnostics }`.** `answer` is a list, or one object for a command about one thing. `more` is how many
  rows are left, and null when there are more and nobody counted them. `project` is the folder of the project, or null.
- **JSON has the parts and the text has the line.** A call is `{ "where": "main+0x10", "address": "0x19d0" }` and `main+0x10  0x19d0`. The
  same object makes both, so they cannot disagree.
- **The same thing has the same name**: `address` is where it is, `where` is the same as `main+0x12`, `file` is a file of the project, `note` is what gander knows about an instruction.
- The text leaves out what is empty. JSON has it, as null or an empty list.

## Considered options

- **Keep the old names next to the new ones**: nobody depends on them yet, and two names for one thing are what we want to avoid.
- **`gander listing`, a table of a whole function**: `code` from the start of the function is the same.
- **The same limit in all commands**: `functions | grep parse` would lose rows. See [ADR 0009](0009-agents-are-first-class.md).
- **`--all`, or `gander project uses`, for the questions about a project**: another way to say the same command, and `--all` would leave a command without its
  first word.

## Consequences

Comparing two versions of a file will be `gander changes ./old ./new`: the first word is still the file, and its answer is a list. Corrections by hand, such as
a function that never returns, are commands that write, so they get `--remove`, `--reason` and `undo` with no more work.
