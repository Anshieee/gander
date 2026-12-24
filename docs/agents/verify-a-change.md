# Verify a change before you hand it over

1. Run `bun run typecheck` and `bun test`.
2. Review the diff and fix what you find. Do this for code another agent wrote too.
3. Review the diff a second time with exactly this prompt, and apply what it finds:

   > We want to avoid overdefensive validations that are already asserted ahead of time or
   > result in acceptable errors downstream. We want to avoid overly generalized functions or
   > small one-time-use helpers. We want to avoid tests that are redundant or not valuable
   > enough. There may be none. If so, just say so.

   Checks on input from outside gander stay: the bytes of a file, and what a debugger or an
   agent sends. Then run step 1 again if the code changed.
4. Run the change live. For each rule, command or key the change adds, do one step
   and look at the result. Add a control: a similar case that must not change.
5. When the change decodes something, compare it with another tool on a real file:
   `llvm-readelf`, `llvm-objdump`, `llvm-pdbutil` or `llvm-dwarfdump`. A difference
   is either a bug or something you can explain.
   When it changes a loader, also run `bun tools/corpus/main.ts check`, which does this for many rare files.
6. When the change touches a request or a fact, run the test that compares the
   incremental result with an analysis from scratch.
7. Report what you ran and what you saw. Name each step you skipped, and why.

Text-only changes need only step 1.

When a refactor changes a test, show that the new test still catches the bug: put
the bug back and watch it fail. Never delete a test that was added for a bug
without asking.

```
checks:   typecheck, bun test (42 passed)
review:   2 bugs fixed; second review found nothing to remove
live:     opened /bin/ls, 3 steps, all as expected
compared: llvm-objdump agrees on all 146 imports
skipped:  incremental test, because no request changed
```
