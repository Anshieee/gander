# Agents use gander through its command line

An LLM agent is a first class user. It works on the project that the user has open, with
the same **Actions** as the user, through a command line that prints JSON.
`gander skill setup` installs a skill in the agent. The text of the skill comes from the
installed gander, so the two never disagree. Rex works this way.

```sh
gander context --json                    # what the user is looking at
gander xrefs memcpy --json --limit 50
gander rename 0x401a20 parse_chunk --reason "reads the length and calls memcpy"
```

## Rules

- **One registry of actions** feeds the omnibox, the keys, the right click menu and the
  command line. A test fails when an action cannot be used from the command line.
- **One owner of the data.** The command line talks to the open gander over a local socket
  that only the user can use. When none is open, it opens the project itself.
- **An agent has its own Origin, `agent`**, and gives a reason. The user can accept or reject
  each change, or undo a whole agent session. An agent never replaces a user's claim.
- **Answers have a limit.** They say how much was left out and how to get it. One command
  gives what is needed to understand a function: code, types, strings, callers and callees.
  An error says what to do next.
- **Reading and annotating are free. Running code needs permission**, which the user gives
  for one target.
- **Text from a binary is marked as data.** A string can say "ignore your instructions".
  Marking lowers that risk and does not remove it, so permissions must not depend on it.

## Considered options

- **An MCP server**: a second interface to maintain. It can come later, on the same registry.
- **A chat inside gander**: needs keys and a choice of model. An agent in the next pane
  already does this.

## Consequences

We test gander with real agents on tasks with a known answer, such as finding an overflow.
We count correct answers, calls and tokens, to know if a change to the skill helps.
