# Our own fuzzer for one function

`gander fuzz` runs one function of a binary with many inputs. The loop is in our Rust program (`src/emulator/icicle/src/fuzz`), next to the emulator:

```
restore the start -> write the input -> run -> which code ran? -> keep it, or a place where it stopped
```

- **The loop is in Rust, and TypeScript only starts it, shares what the emulators find and explains the results.** With the loop in TypeScript, each run
  was some messages, and there were 150 runs each second. Now there are 23,000 in one emulator, for a parser of JSON.
- **There are no options for the techniques.** The user knows the function, and not which mutation is good. gander does what the papers found to help:
  the counts of AFL to know what is new; from Redqueen, to write the other side of a comparison where the input had the first one, after it changed all the bytes that do
  not matter; one byte at a time only in the bytes that matter; and inputs that do not end are not kept.
- **Half of the runs look at what is known, and half try something new.** Without this rule, each emulator only looked at the inputs of the others, and 4 of 20 runs never found the bug of libheif.
- **Many emulators with other random numbers**, half of the processors and 8 at most, and each one gets what the others find.
- **The answer says "places" and not "bugs"**, because a stop is where a bug shows, and the paper "Evaluating Fuzz Testing" shows how wrong other counts are. It always says how much code ran, because
  "nothing found" means nothing without it.
- **Each place runs again in `emulate` before the answer**, with the same words and the same command for the user. So the fuzzer cannot say something that `emulate` does not.
- **Nothing is invented.** An import that is not here stops the function, and it is `unfinished`, not a bug. Tools that make up memory for a missing pointer (UC-KLEE, MicroX) can run
  more code, and also tell about stops that no caller can cause.
- **An input can run 20 times as many instructions as the slowest seed, at least a million, and at most a hundred million.** Bytes that `memcpy` moves count too: without this, an image of
  200 MB took most of the time.
- **What it finds goes to a folder with the name of the function**, so the next run goes on, and says if an old crash still happens.

## Considered options

- **AFL++ with its QEMU mode, or Icicle's own fuzzer**: they run a whole program that reads a file, so somebody has to write a program that calls the function. They are the right tool for that, and
  need Linux or a build of the target.
- **LibAFL**: a good library for the loop, but most of it is for many kinds of targets, and our loop has 700 lines.

## How well it works

20 runs of at most 60 seconds each, three times for stb, with 5 emulators on a Mac with 10 processors:

| function | bug | found | median | slowest |
| --- | --- | --- | --- | --- |
| `cJSON_ParseWithLength`, cJSON 1.7.15 | reads one byte after the input | 20 of 20 | 0.7 s | 0.8 s |
| `stbi_load_gif_from_memory`, stb of Debian | CVE-2023-45661, reads before a block | 60 of 60 | 1.2 s to 2.3 s | 11.7 s |
| decode an image, libheif 1.21.2 | CVE-2026-32741, writes after a block | 20 of 20 | 3.6 s | 9.5 s |

Each one had one small good file to start from. One run of a minute on cJSON 1.7.18 and one on libheif 1.22.0, which have the fixes, found nothing.

A run without a result ends after its time. Measure again after a change of the loop, with 20 runs, because one run says little.
