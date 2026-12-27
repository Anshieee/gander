# Does gander help an agent?

We measure it: the same agent solves the same exercises with gander, and with the usual tools (Ghidra, gdb, objdump, strace, radare2,
angr). A script checks each answer. How to run it is in [tools/benchmark](../../tools/benchmark/README.md).

## What we know so far

- **Agents solve about the same with gander as with the usual tools:** 33 of 36 against 33 of 35. In round 1 nothing was wrong. In round 2, with harder
  exercises, only the comparison of two versions of a program made them fail, in both groups.
- **gander is not faster in general.** It is faster in some exercises and slower in others, and the notes of the agents say why.

### Round 2: harder exercises

2026-12-26, gander `220e11d`, Claude Opus 5.6, 6 exercises, 4 trials of each in both groups. The seconds are the middle, and then the shortest and the longest:

| Exercise | gander: solved | gander: seconds | usual: solved | usual: seconds |
|---|---|---|---|---|
| `ledger`: write a converter between two file formats, from two C++ programs | 4 of 4 | **145** (116 to 193) | 4 of 4 | 317 (142 to 596) |
| `firmware-page`: a write outside of a buffer, between two libraries of a router | 4 of 4 | **58** (53 to 97) | 4 of 4 | 70 (54 to 80) |
| `firmware-wifi`: two libraries of a router that read one file in different ways | 4 of 4 | 76 (55 to 96) | 4 of 4 | **52** (44 to 162) |
| `database`: from a core dump to the mistake in a changed SQLite | 4 of 4 | 91 (59 to 142) | 4 of 4 | **66** (62 to 69) |
| `engine`: from a crash to the mistake in a changed JavaScript engine | 4 of 4 | 262 (87 to 375) | 4 of 4 | **190** (81 to 231) |
| `versions`: the one changed function of Janet, between two builds with other compiler options | 1 of 4 | 2122 (1665 to 2592) | **2 of 4** | 2150 (126 to 3241) |

- **Four trials are few.** The largest difference is in `ledger`, and there the ranges overlap too. 1 of 4 against 2 of 4 can be luck.
- **`ledger`:** Ghidra gave up on `main` of both programs, and gander did not.
- **`engine`:** the agents wanted all the code that uses `[state+0x150]`. gander cannot search for it, so some printed function after function: 233 commands
  in the middle, against 18.
- **`database`:** gander shows the stack of a core and not its memory, where the SQL is. The agents read it with Python.
- **`versions`:** all 8 agents asked for the same: pair the functions of two programs. With gander they wrote that themselves, with about 3,000 commands each.
  The 5 that failed gave no wrong answer: all said that they did not know.

After the trials we tried a newer gander, `e5fcbf6`, which has `gander changes old new`. It pairs the right two functions, `0x418c00` and `0x423a20`, in 9 seconds. But it is one
of 300 changed pairs, in order of address, with 1,266 more functions without a pair. So the answer is there, and the agent still has to find it.
Today the answer is in row 28 of 558, because functions with a new check are first, and 750 functions have no pair.

#### Why not to trust round 2 too much

- **The lid of the computer was closed** during most of the trials of the usual group (00:57 to 09:38). The computer was in a sleep mode, so those times may be too long.
- Tests of other work ran next to `t029`, `t030`, `t031`, `t032`, `t035`, `t041`, `t055` and `t067`, for a few minutes at most in each one.
- `TASK.md` did not tell the usual group that `decompile <file> all` shows every function. Several asked for it. Now it says it.
- The agents of `database` and `engine` knew the public source of the original, and some of `versions` too (`remembered: source`). `ledger` and the router are ours, so nobody knew them.
- `database` is too easy: the SQL that breaks the program is in the core as text.
- `t032` printed parts of logs of round 1, about another exercise, and said it. `t036` read 200 bytes of a report about `engine`. Neither was an answer to
  their exercise. Now the files of finished trials are hidden.

### Round 1: small exercises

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

#### Why not to trust round 1 too much

- The analysis of Ghidra was ready before its trials started. It takes 15 s to 3 minutes. gander analyzed during the trial.
- The Linux of the usual tools is an emulated computer, so gdb is slow. On a real one, `script` would be faster.
- In round 1, Ghidra ran without a person and did not make functions for code that is only used through a pointer. For the next rounds our script does.
- We changed the usual tools during the round, to fix mistakes of ours. Two trials (`t008`, `t010`) had a broken `decompile`. `t008` was repeated as `t025`.
  `t010` was also stopped by a safety check, so it was not repeated.
- The model remembers public contests. In `weather` it said that it knew the flag. In five more trials it knew the exercise and not the flag.
- Both groups had one more source of help: general knowledge, such as the source of Lua.

## What to improve in gander

From the notes of the agents, checked by us. The first ones cost most.

Fixed after round 1:

- **Go programs crashed at random in `run`**: 57 of 200 runs, and now 0 of 200. It was a bug of QEMU on ARM64: it gave the program addresses of 48 bits, and
  x86-64 has 47. On a real Linux, 0 of 40 crashed.
- **`bytes` started before the address**: it gave whole rows, and one agent joined them and got a wrong answer first. Now it gives exactly the bytes that you ask for.
- **`run --read` did not take names or addresses of the file.** Now it does, as `--at`.
- **`--if` did not compare two registers.** It has a new syntax: `rdx>rcx`, `u32[rsp+8]!=0`, `text[rdi]=="hello"`. Before we wrote it, three agents
  got 12 conditions to write, each one with another syntax: `[rsp+8:4]`, `u32(rsp+8)` or `u32[rsp+8]`. All three wrote the 12 as we expected, so
  that did not decide it. We chose brackets with a type because `u32(rdi)` looks like a conversion.
- **The guide was 21% of what an agent read.** It had 25,000 letters, and now it has 7,600 and one page for each topic. Words such as `dword ptr`, which some
  agents cut out, were only 2%, so they stay. The next round will say if agents still find what they need.
- **`run` did not stop at the first write outside of a heap block**, and `script` needs it. Now `--at bad-write` does, and one command gives the answer of `script`.
  Of 400 bad writes at places that we know, it found 400, and it stopped at no good one, with 15 kinds of glibc and musl, and in
  programs of Debian such as Python with threads, Perl, sort and git.
- **`emulate` showed a text as numbers** in a program without debug information. Now the size comes from the symbol: `flag = "01011100010001110000"`, and before it was three
  numbers, the first one `0x3030313131303130`.
- **`code` showed bytes that never run** when the loader writes code, and `bytes` showed the new ones without saying it. Now both show what the program has when it
  starts, and say which relocation wrote it. `relocations` lists them. In `eldar`, `0xa290c2` was `add byte ptr [rax - 0x80], al`, and now it is `mov rdi, 0x404040`.
- **The cases of a `switch` were not at their targets.** Now they are, with the values of the source, also when the first one is not 0: `case 3, 5..7` and `default`.
  In 2,663 tables of sqlite, lua, zlib and redis, with gcc and clang, we found no wrong value. In our example, Ghidra has the same values at the same places.
- **`main` of Go was not found**, and only some commands said which names are near. Now all of them do, also `run --at`, with `main.main` first.
- **`run` kept only the end of a long output, and did not say it.** Now `notes` says how many bytes there were, and `--output` saves all of them. The lines that QEMU wrote there are gone.
- **A place with an index had no note.** Now `[rax*8 + 0x5100]` is `table[...]`, and `[rcx + rax*8]` too when `rcx` has the address. A program without symbols gets the
  address, as in `0x5100[...]`. In sqlite, lua, zlib and redis, 4,263 names are those of the relocations and 2 are not. The names do not say which element it is.

Fixed after round 2:

- **A handler in a table had the name of the next row.** gander did not take `"/"` for a name, and the table after it filled the hole. Now the code that uses a table says where it starts,
  and gander compares each table with the same one moved by one row. In 661 programs with symbols, 43 of 18,630 names are wrong, and before 1,798 of 16,894 were.
  In 263 more programs, which we did not use to choose the rule, 13 of 12,234, and before 308 of 11,743.
- **No search for the code that uses an offset.** `offset program 0x150 write` finds it, also when an instruction writes 16 bytes and the offset is in the middle.
  This found one more mistake: `movups [rdi], xmm0` and most of AVX looked like reads. Now LLVM and gander agree on the 3,478 kinds of instructions of five programs.
- **No way to read the memory of a core.** `strings`, `bytes` and `uses` take a core dump, and `heap` says where its heap is broken. In `database` it is one command: the block at `0x642f80`.
  In 20 core dumps with glibc 2.31, 2.39, 2.42 and 2.44, `heap` has the 7,040 blocks that the programs printed. Between two broken blocks it leaves some out, which was 8 of them.

Fixed after round 2, each one a command that did not take what another one takes:
- **`run` and `links` wanted another folder in `--libraries`.** `rootfs/lib` works in both now. When no folder has the loader, `run` says that the libraries are those of Debian.
- **`write:` in `--at` did not take a sum.** `write:0x567960+0x150:4` works, as in `--read`.
- **`strings program gc` did not show `"gc"`.** Strings of one to three letters are there for who looks for them, when something uses them.
- **`run --stdin /dev/null` failed.** It works, and so does `<(...)` of a shell.

From round 2, not fixed yet. The first ones cost most:

| What | Seen in | Example |
|---|---|---|
| With other compiler options, the order of `changes` says little | `versions`, all 8 agents | the function with the fix is in the middle of 400 to 600. We measured "the rarest number first": better in two programs, worse here |
| Code of the C++ library fills a function | `ledger`, both groups | one line for each `std::string::push_back` |
| One command for each function | most exercises | the code of all the own functions of a library, without stubs |
| A table of virtual functions looks like a text | `ledger` | `lea rcx, [rip + 0x1ae783] ; "Pd@"`, and it is the one of `NewFormat` |
| A string with one letter has no text in a note | `firmware-wifi` | `(no name)` in place of `"\\"` |
| `functions --own` starts with pieces of the stubs | `ledger` | about 30 rows such as `sub_40101e`, of 2 bytes |
| gander uses the default context of Docker | our own work | after Docker Desktop started, its images were not there |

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

1. Fix the first rows of the table of round 2, for all programs and not for these six.
2. Repeat the 24 trials of gander with the new version. The 24 of the usual tools stay as they are.
3. Two or three new exercises for both groups. The six of round 2 are now used to improve gander, so they only say if a fix works, and not if gander got better in general.

These public exercises are for the end, and nobody should look at them to improve gander: `maze` and `steady_counting` (CSAW), `rabbithole` (CSAW), `sprint`, `dialtone` and `lay-z` (Google CTF).

## For a presentation

- **The question:** can an agent do real reverse engineering in a terminal, without a decompiler?
- **The honest answer today:** yes, it solved 33 of 36, and with Ghidra and gdb it solved 33 of 35. gander is faster in some exercises and slower in others.
- **What is hard with every tool:** one changed function between two builds with other compiler options. 5 of 8 trials did not find it.
- **A good demo:** `script`. A changed Lua, 1.3 MB without symbols, breaks its heap. In 109 s the agent found the comparison at `0x406e83`, and showed the exact limit:
  1536 letters write one byte outside, and 1535 write none.

  ```lua
  ("x%s"):format(("x"):rep(1536))
  ```

- **A good story:** the benchmark tests the tools too. An agent said that Go crashed at random, and it was a bug of QEMU that also happens without gander.
- **Before it, in tests of one trial without a comparison:** a hidden command in a changed Redis (61 s), a pack format in Rust (71 s, 30 commands, and 82 before `run --get` and `strings`),
  and a program with 1604 layers that decrypt each other (2 min 47 s).

The transcript, notes and answers of each trial are in `~/.cache/gander/benchmark/rounds`, outside of the repo, because they have the flags.
