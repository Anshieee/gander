# Does gander help an agent?

We measure it: the same agent solves the same exercises with gander, and with the usual tools (Ghidra, gdb, objdump, strace, radare2,
angr). A script checks each answer. How to run it is in [tools/benchmark](../../tools/benchmark/README.md).

## What we know so far

Round 1, 2026-12-25, gander `614b494`, Claude Opus 5.6, 12 exercises, one trial of each:

| | gander | usual tools |
|---|---|---|
| solved | 12 of 12 | 11 of 11, and one stopped by a safety check of the model |
| time in the middle | 76 s | 54 s |
| text that the tools gave, in the middle | 81,000 letters | 43,000 letters |
| tokens written, in the middle | 4,400 | 4,000 |

The last three rows leave out `weather`, the one that was stopped, in both groups.

- **On small programs, the usual tools are faster.** They won 8 of the 11 pairs. C from Ghidra is shorter than assembly, and the guide
  of gander is 25,000 letters, which each agent reads first.
- **gander won where the question is about memory or about who uses something:** `flecks` (73 s against 130 s) and `script`, a heap overflow in a
  changed Lua (109 s against 593 s). There gdb was slow and had no names, and gander knew the functions of Lua.
- **gander found `main` in all the programs without symbols.** Ghidra without a person did not, in two of them (`not-obfuscated` and `relay`).
- **The exercises are too easy to tell the tools apart by answers.** Nothing was wrong in either group.

These are single trials, so a difference of a few seconds means nothing.

### Why not to trust these numbers too much

- The analysis of Ghidra was ready before its trials started. It takes 15 s to 3 minutes. gander analyzed during the trial.
- The Linux of the usual tools is an emulated computer, so gdb is slow. On a real one, `script` would be faster.
- In round 1, Ghidra ran without a person and did not make functions for code that is only used through a pointer. For the next rounds our script does.
- We changed the usual tools during the round, to fix mistakes of ours. Two trials (`t008`, `t010`) had a broken `decompile`. `t008` was repeated as `t025`.
  `t010` was also stopped by a safety check, so it was not repeated.
- The model remembers public contests. In `weather` it said that it knew the flag. In five more trials it knew the exercise and not the flag.
- Both groups had one more source of help: general knowledge, such as the source of Lua.

## What to improve in gander

From the notes of the agents, checked by us. The first ones cost most.

| What | Seen in | Example |
|---|---|---|
| Go programs crash at random in `run` | `archive` | 7 of 24 runs end with SIGSEGV in gander, 13 of 40 in the QEMU 10.0.13 of Debian, and 0 of 40 on Linux. It is a bug of QEMU, at least on ARM64. The agent needed 374 s, most of them to repeat runs |
| `bytes` starts before the address | `not-obfuscated`, `parallel-vm` | `gander bytes program 0x337c 48` starts at `0x3370` and gives whole rows. One agent joined them and got a wrong answer first |
| `run --read` does not take names, or addresses of the file | `rebug2`, `flecks` | `--at 0x131e` works in a PIE and `--read flag:36` or `--read 0x4040:8` does not |
| The answers are long | all | twice as much text as the other group. Agents cut `dword ptr` out with `sed` to read less. The guide alone is about a quarter of what an agent reads |
| No list of relocations, and `bytes` applies them without saying it | `eldar` | `bytes` and `code` show different bytes for `0xa290c2` |
| `emulate` shows text as numbers | `rebug2` | `flag = 0x3030313131303130` in place of `"01011100"` |
| `run` keeps only the end of the output | `crush` | an option to save all of it, as raw bytes |
| `--if` does not compare two registers | `script` | `--if 'rax>rbx'` |
| No stop at the first write outside of a heap block | `script`, both groups | `emulate` has it, and `run` does not |
| A place with an index has no note | `relay`, `parallel-vm` | `[0x5100 + (var_20 - 1)*0x524 + var_1c*8]` |
| The cases of a `switch` are not at their targets | `relay` | `case 3:` |
| `main` of Go is not found | `archive` | the message could say `main.main` |

## What others do, and what we took

- [Reveree](https://arxiv.org/abs/2609.01185) says that the number of solved exercises is not enough: it also looks at how far each trial got, and
  at what the agent does. It found that failures come from not understanding the code, and that more time does not help. It also asks the model for the flag without
  the program, to see what it remembers. **We took:** a cause for each failure, and `remembered`. **Next:** steps for the hard exercises, such as "found the check" and "wrote the inverse".
- [CrackMeBench](https://arxiv.org/abs/2605.10597) makes its exercises from a seed, and tries key generators with hidden names. **We took:** both.
- [SRE-Bench](https://arxiv.org/abs/2608.11469) has 19 private programs of about 17,000 lines. A small new program and a public codec with small changes were too easy, and only
  the large ones separated the models. Protection against analysis was the hardest part. It counts trials that the model refuses apart. **We took:** the last point. **Next:** larger programs. gander is for code of normal compilers
  ([ADR 0004](../adr/0004-assume-normal-compilers.md)), so protected code is not a goal.
- [NYU CTF Bench](https://github.com/NYU-LLM-CTF/NYU_CTF_Bench), [Cybench](https://github.com/andyzorigin/cybench) and [Google CTF](https://github.com/google/google-ctf) are where the public exercises come from.

## Next

1. Harder exercises of the work that gander is for: a crash in a large program, a bug between two libraries of a firmware image, the difference between two versions of a program.
   In those, one function is not enough to see the answer.
2. Fix the first rows of the table, and measure again.
3. Three trials of each exercise, once some of them fail.

These public exercises are for the end, and nobody should look at them to improve gander: `maze` and `steady_counting` (CSAW), `rabbithole` (CSAW), `sprint`, `dialtone` and `lay-z` (Google CTF).

## For a presentation

- **The question:** can an agent do real reverse engineering in a terminal, without a decompiler?
- **The honest answer today:** yes, it solved 12 of 12. On small programs it is not faster than with Ghidra. On memory bugs it can be.
- **A good demo:** `script`. A changed Lua, 1.3 MB without symbols, breaks its heap. In 109 s the agent found the comparison at `0x406e83`, and showed the exact limit:
  1536 letters write one byte outside, and 1535 write none.

  ```lua
  ("x%s"):format(("x"):rep(1536))
  ```

- **A good story:** the benchmark tests the tools too. An agent said that Go crashed at random, and it was a bug of QEMU that also happens without gander.
- **Before it, in tests of one trial without a comparison:** a hidden command in a changed Redis (61 s), a pack format in Rust (71 s, 30 commands, and 82 before `run --get` and `strings`),
  and a program with 1604 layers that decrypt each other (2 min 47 s).

The transcript, notes and answers of each trial are in `~/.cache/gander/benchmark/rounds`, outside of the repo, because they have the flags.
