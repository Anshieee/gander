# Corrections are input of the analysis, which starts again from zero

The user or an agent can say three things that gander got wrong or cannot know:

```
gander returns ./a.out fatal never             # or always. A function, an import, or one call
gander start ./a.out 0x401a20                  # a function starts here. With "no", none does
gander targets ./a.out 0x401b10 0x401b20 0x401b48
gander targets ./a.out 0x401b10 table:0x4a2000:60
gander corrections ./a.out
```

They are edits ([ADR 0007](0007-user-edits-apart-from-analysis.md)), with undo, `--reason` and `--remove`. An agent does not replace what the user said.

## Rules

- **The analysis is a function of the file and its corrections.** A new correction runs all of it again, and never changes an old result.
- **What a person says wins** over the symbols, the debug information, and what gander finds. The analysis cannot take it back.
- **A call wins over its function.** `error(1, 0, "bad file")` ends the program, and `error(0, 0, "warning")` returns.
- **Where no function starts, the function before it has the code**, when something reaches it. A call there is still `call parse+0x40`.
- **A function can start in the middle of an instruction**, with a warning, because the instruction on the screen can be the wrong one.
- **The targets of a jump replace the ones that gander found.** The edit keeps what the user wrote: a table and its size, or the addresses.
- **gander says what changed**: `3 functions changed, 1 new, 1 gone: sub_149d0`. A correction can also take away a real function that gander had
  found by accident.
- **The cache has the hash of the corrections.** It keeps two results for each file: the one without corrections, and the last one with them.
- **A new version of the file gets the corrections first**, compared without them, and then the other edits. The targets of a jump must all have a sure
  place. An import is the one with the same name.
- On the screen they are actions of `ctrl+o`, about the function or the selected row. Doing one again takes it away. The row says who corrected it.
- A correction where a function starts is about the function, also when its first instruction is a call.
- The screen shows the old result until the new one is ready. Corrections that come together make one analysis.

## Why from zero

A prototype (branch `corrections-prototype`) gave corrections to 83 programs of the corpus, without their symbols and `.eh_frame`:

- Nothing changed between two runs. But the order in which gander learns things does change the result: when it knew from the start which functions never
  return, the result was another one in 6 programs. A change of an old result would depend on the order of the corrections, and undo could not go back.
- One correction changes 2 functions in most cases, and up to 192.
- 0.9 MB of code took 0.5 to 2.5 seconds, and 2.7 MB took 8, with other work on the computer.
- The 512 wrong starts went away. Some hid another one, so 67 new ones appeared.

## Other tools

- IDA has "Does not return" for a function, and Binary Ninja has `can_return`. Neither page that we read has it for one call.
- Binary Ninja has `set_user_indirect_branches` and `remove_user_function`, and does not make the removed function again.
- Ghidra has the script `SwitchOverride`, which takes the addresses.

## Considered options

- **Analyze only the functions that change**: faster, but see above. It can come later, if it gives the same result as from zero.
- **Keep the addresses of a table**, and not the table: nobody could read it again in a new version of the file.
- **Targets of a computed call**, such as `call rax`: other work.
