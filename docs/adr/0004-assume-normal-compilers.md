# Assume that a normal compiler produced the binary

gander is for security research on real software. Obfuscated code, packers and
tricks against analysis are not a priority. When a simplification helps the
researcher and only fails on hostile code, we take it.

Malware tools must doubt everything. We can trust more:

- Function starts from symbols, `LC_FUNCTION_STARTS`, `.eh_frame` and `.pdata` are
  right.
- Functions follow the platform's calling convention, so a call keeps the
  registers that the convention says it keeps.
- Code does not change itself, and instructions do not overlap.
- A jump table has the shape that known compilers write.
- A library function is what its import name says.

## Consequences

- An assumption is stated in the code that uses it. When a file breaks it, gander
  shows a diagnostic if it can notice.
- The user can correct any result by hand.
- This is about analysis quality, not about safety. An input file is still
  untrusted: a loader checks every size and offset, and opening a file never runs
  it.
