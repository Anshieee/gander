import { expect, test } from "bun:test";
import { readCrashLog } from "./crashLog.ts";

/** The number, the name and the place of each frame. */
const read = (log: string) => readCrashLog(log).map(({ title, frames }) => [title, ...frames.map(({ index, name, source, module }) => [index, name, source ? `${source.file}:${source.line}` : module?.path ?? null].join(" "))]);

// From gdb 7.0 of Debian 6. A new gdb writes the same, at any width of the terminal.
const HANDLER = `Program terminated with signal 11, Segmentation fault.
#0  hit (at=0x10) at more.c:9
9	APART void hit(int *at) { *at = 1; }
#0  hit (at=0x10) at more.c:9
No locals.
#1  0x0000000000400709 in again (signal=<value optimized out>) at more.c:12
No locals.
#2  <signal handler called>
No symbol table info available.
#3  hit (at=0x0) at more.c:9
No locals.
#4  0x00000000004007f3 in main (count=<value optimized out>, 
    arguments=<value optimized out>) at more.c:19
        how = <value optimized out>`;

test("gdb cuts a long frame in several lines", () => {
  expect(read(`Thread 5 (Thread 465):
#0  0x00007f7d4ae45c75 in pthread_join (threadid=140176075319040, 
    thread_return=0x0) at pthread_join.c:89
#1  0x00000000004007c1 in main (count=<value optimized out>, 
    arguments=<value optimized out>) at more.c:18
#2  0x00007f7d4abaaabd in clone ()
    at ../sysdeps/unix/sysv/linux/x86_64/clone.S:112
#3  0x00007f7d4abaaabd in raise () from /lib/libc.so.6
    at = 5`)).toEqual([["Thread 5 (Thread 465):", "0 pthread_join pthread_join.c:89", "1 main more.c:18", "2 clone ../sysdeps/unix/sysv/linux/x86_64/clone.S:112", "3 raise /lib/libc.so.6"]]);
});

test("the lines of the source and the variables that gdb writes are not a title or a part of a frame", () => {
  expect(read(HANDLER)).toEqual([
    ["Program terminated with signal 11, Segmentation fault.", "0 hit more.c:9"],
    ["", "0 hit more.c:9", "1 again more.c:12", "2  ", "3 hit more.c:9", "4 main more.c:19"],
  ]);
});

test("the frame that a signal stopped did not call the handler", () => {
  expect(readCrashLog(HANDLER)[1]!.frames.map(({ isExact }) => isExact)).toEqual([null, null, null, true, null]);
});

test("a name can start with a parenthesis", () => {
  expect(read("#0  (anonymous namespace)::run (x=1) at a.cc:3\n#1  0x12 in (anonymous namespace)::Box::open(int) () from /lib/a.so")).toEqual([
    ["", "0 (anonymous namespace)::run a.cc:3", "1 (anonymous namespace)::Box::open(int) /lib/a.so"],
  ]);
  expect(read("==1==    at 0x12: (below main) (libc-start.c:226)")).toEqual([["", "0  libc-start.c:226"]]);
});

test("the sanitizers of threads and of memory write the line and also the place in the file", () => {
  expect(readCrashLog("    #0 hit /w/more.c:9 (more-tsan+0x1255) (BuildId: 57db)\n    #1 <null> <null> (libtsan.so.2+0x5079a)")[0]!.frames).toMatchObject([
    { name: "hit", source: { file: "/w/more.c", line: 9 }, module: { path: "more-tsan", offset: { from: "memory", value: 0x1255n }, buildId: "57db" } },
    { name: null, source: null, module: { path: "libtsan.so.2" } },
  ]);
});
