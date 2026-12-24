import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readCrashLog, readDebugInfo } from "../../loaders/index.ts";
import { hex } from "../../shared/index.ts";
import { analyzeImage } from "../openImage.ts";
import { findCrash } from "./findCrash.ts";

// Built from crash.c. The logs of ASan, Valgrind and glibc are real, without some of their lines.
async function read(name: string) {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf", name)).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
}
const crash = await read("crash");

/** The address of each frame, in each stack. */
function find(log: string, open = crash, path = "/some/where/crash") {
  const found = findCrash(open, path, readCrashLog(log));
  return "problem" in found ? found.problem : found.map(({ title, frames }) => [title, ...frames.map(({ at }) => at && hex(at))]);
}

test("the frames of ASan are calls, also the ones without the name of the file", async () => {
  const log = `=================================================================
==40==ERROR: AddressSanitizer: heap-use-after-free on address 0x602000000011 at pc 0x555555555323
WRITE of size 1 at 0x602000000011 thread T0
    #0 0x555555555322 in put /w/crash.c:10
    #1 0x555555555389 in reuse /w/crash.c:12
    #2 0x5555555554cb in main /w/crash.c:25
    #3 0x7ffffef6b249 in __libc_start_call_main ../sysdeps/nptl/libc_start_call_main.h:58
    #4 0x555555555190 in _start (/w/crash-asan+0x1190)

freed by thread T0 here:
    #0 0x7fffff1dc6a8 in __interceptor_free ../../../../src/libsanitizer/asan/asan_malloc_linux.cpp:52
    #1 0x55555555537c in reuse /w/crash.c:12

SUMMARY: AddressSanitizer: heap-use-after-free /w/crash.c:10 in put
`;
  const stacks = [
    ["AddressSanitizer: heap-use-after-free on address 0x602000000011 at pc 0x555555555323; WRITE of size 1 at 0x602000000011 thread T0", "0x131e", "0x1385", "0x14c7", null, "0x118b"],
    ["freed by thread T0 here:", null, "0x1378"],
  ];
  const open = await read("crash-asan");
  expect(find(log, open, "crash-asan")).toEqual(stacks);
  // Without the line of `_start`, the names and the place in the page say where the file was.
  expect(find(log.replace(/.*_start .*\n/, ""), open, "crash-asan")).toEqual([stacks[0]!.slice(0, -1), stacks[1]!]);
});

test("the frames of Valgrind have only names, and the first one is the instruction that failed", () => {
  expect(find(`==55== Invalid write of size 1
==55==    at 0x109210: put (crash.c:10)
==55==    by 0x10927A: reuse (crash.c:12)
==55==    by 0x1093A4: main (crash.c:25)
==55==  Address 0x4a39041 is 1 bytes inside a block of size 8 free'd
==55==    at 0x484417B: free (in /usr/libexec/valgrind/vgpreload_memcheck-amd64-linux.so)
==55==    by 0x10926D: reuse (crash.c:12)`)).toEqual([
    ["Invalid write of size 1", "0x1210", "0x1276", "0x13a0"],
    ["Address 0x4a39041 is 1 bytes inside a block of size 8 free'd", null, "0x1269"],
  ]);
});

test("glibc writes how far each frame is from the file or from a name", () => {
  expect(find(`./crash(+0x11f4)[0x5555555551f4]
/lib/x86_64-linux-gnu/libc.so.6(+0x3c050)[0x7fffff620050]
./crash(put+0x6)[0x555555555210]
./crash(main+0x41)[0x555555555300]
./crash(_start+0x21)[0x555555555111]`)).toEqual([["", "0x11ef", null, "0x1210", "0x12fb", "0x110b"]]);
});

test("the kernel says how the instruction used the memory", () => {
  expect(find(`[1.2] crash[63]: segfault at 8 ip 0000555555555210 sp 00007ffffffcaa10 error 6 in crash[1210,555555555000+1000] likely on CPU 3
[1.3] crash[64]: segfault at 0 ip 0000557777777210 sp 00007ffffffcaa10 error 4 in crash[557777777000+1000]
[1.4] traps: crash[65] trap divide error ip:555555555384 sp:7ffd error:0 in crash[555555555000+1000]`)).toEqual([
    ["it writes 0x8, and it cannot", "0x1210"], ["it reads 0x0, and it cannot", "0x1210"], ["trap divide error", "0x1384"],
  ]);
});

test("gdb and systemd", () => {
  expect(find(`\x1b[31mProgram received signal SIGSEGV\x1b[0m
#0  put (to=0x0, at=8) at crash.c:10
        inside = 5
#1  0x0000555555555300 in main (count=<optimized out>) at crash.c:23`)).toEqual([["Program received signal SIGSEGV", "0x120a", "0x12fb"]]);
  expect(find(`Stack trace of thread 63:
#0  0x0000555555555210 n/a (crash + 0x1210)
#1  0x0000555555555300 main (crash + 0x1300)
#2  0x00007fffff60b24a n/a (libc.so.6 + 0x2724a)`)).toEqual([["Stack trace of thread 63:", "0x1210", "0x12fb", null]]);
});

test("the first frame did not call anything, also when it is after a call", () => {
  expect(find("#0 0x555555555300 main (crash + 0x1300)\n#1 0x555555555300 main (crash + 0x1300)")).toEqual([["", "0x1300", "0x12fb"]]);
});

test("the build ID counts more than the name of the file", () => {
  const frame = (path: string, id: string) => `#0 0x5555 (${path}+0x1210) (BuildId: ${id})`;
  expect(find(frame("/w/renamed", "9c1c6715f2c2df436fb5812f658e87a62efa1ed9"))).toEqual([["", "0x1210"]]);
  expect(find(frame("/w/crash", "00ff"))).toStartWith("no call of the log is in crash");
});

test("a log of another program says which one", () => {
  expect(find("#0 0x5555 (/w/other+0x1210)\n#1 0x7ffff (/lib/libc.so.6+0x10)")).toBe("no call of the log is in crash. The log has other, libc.so.6");
  expect(find("hello")).toBe("there are no calls in the log that gander can read");
});

test("a log can name the part of a function that the compiler moved away", async () => {
  const log = "#0  0x00007ffff7fc1037 in update.cold () from /lib/cold.so\n#1  0x00007ffff7fc1066 in update () from /lib/cold.so\n";
  expect(find(log, await read("cold.so"), "/lib/cold.so")).toEqual([["", "0x1037", "0x1065"]]);
  // With debug information, gdb writes the name of the function also for its part.
  for (const name of ["update.cold", "update"]) expect(find(`#0  0x00007ffff7fc1037 in ${name} ()`, await read("cold.so"), "/lib/cold.so")).toEqual([["", "0x1037"]]);
});
