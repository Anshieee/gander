# Agents use gander through its command line

An LLM agent is a first class user. It works on the project that the user has open, with
the same **Actions** as the user, through a command line that prints JSON.
`gander skill setup` installs a skill in the agent. The text of the skill comes from the
installed gander, so the two never disagree. Rex works this way.

```sh
gander function ./a.out 0x401a20
gander uses ./a.out memcpy --json --limit 50
gander rename ./a.out 0x401a20 parse_chunk --agent --reason "reads the length and calls memcpy"
```

## Rules

- **One registry of actions** feeds the omnibox, the keys, the right click menu and the
  command line. A test fails when an action cannot be used from the command line.
- **One owner of the data.** Names, comments, marks and declarations are in a file that the command line and an open gander
  share ([ADR 0007](0007-user-edits-apart-from-analysis.md)), and each one sees what the other did.
  What only the open gander knows, such as what is on the screen, will need a local socket that only
  the user can use.
- **An agent has its own Origin, `agent`**, and gives a reason. The user can accept or reject
  each change, or undo a whole agent session. An agent never replaces a user's claim.
- **Answers can have a limit** (`--limit`), and they say how much was left out and how to get it.
  There is none without the option, because a pipe to `grep` would lose rows. Only `function` and `code`
  always have one, because one function can have a hundred thousand instructions. What is left goes to stderr, where `grep`
  does not hide it. `function` gives what is needed to understand a function: code, types, strings, callers and callees.
  An error says what to do next.
- **Reading, annotating and emulating are free**, because the emulator never touches the system.
  **Running code in a real process needs permission**, which the user gives for one target.
- **Text from a binary is marked as data.** A string can say "ignore your instructions".
  Marking lowers that risk and does not remove it, so permissions must not depend on it.

## Considered options

- **An MCP server**: a second interface to maintain. It can come later, on the same registry.
- **A chat inside gander**: needs keys and a choice of model. An agent in the next pane
  already does this.

## Consequences

We test gander with real agents on tasks with a known answer, such as finding an overflow.
We count correct answers, calls and tokens, to know if a change to the skill helps.
