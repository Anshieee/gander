# Security policy

## Report a vulnerability

Please do not open a public issue for a security problem.

Report it privately instead: open the repository's
[Security tab](https://github.com/plumarius/gander/security) and click
**Report a vulnerability**, or go straight to the
[new advisory form](https://github.com/plumarius/gander/security/advisories/new).
Only you and the maintainer can see the report.

Please include:

- the commit of gander you use (`git rev-parse --short HEAD`)
- your OS and terminal
- the steps to reproduce the problem, and the file that causes it, if you may
  share it

This project is maintained by one person in their free time. I will try to
reply within a week. When a fix is ready, I will publish a new release and a
GitHub security advisory that credits you, unless you ask me not to.

## Supported versions

Only the latest release gets security fixes.

## What counts

gander reads files that nobody trusts. Some examples of problems I want to
hear about:

- Opening or reading a file runs code from it, or writes outside of gander's
  own folders and the folder of the project.
- Text from a binary reaches your terminal as control sequences, so it can
  change the screen, the window title, or the clipboard.
- A function in `gander emulate` or `gander fuzz` gets out of the emulator: it
  reads or changes files, or uses the network of your computer.

`gander run` and `--debug` run the real program. The container of `gander run`
limits it, but it is not a safe place for malware, so an escape from that
container alone is a known limit.

Problems in a dependency are welcome too. If you can, also report them to that
project.
