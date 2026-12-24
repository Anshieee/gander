import { expect, test } from "bun:test";
import { readCrashLog } from "./crashLog.ts";

const read = (log: string) => readCrashLog(log).map(({ title, frames }) => [title, ...frames.map(({ name, nameOffset, module }) => `${name}+${nameOffset} ${module?.path}`)]);

// tests/fixtures/logs has whole logs of real kernels.
const LOG = `BUG: kernel NULL pointer dereference, address: 0000000000000008
Oops: 0002 [#1] PREEMPT SMP PTI
RIP: 0010:put+0x5/0x12 [crash_mod]
Call Trace:
 <TASK>
 ? __die+0x81/0xc3
 choose+0x17/0x20 [crash_mod 5c0f8a3b5c0f8a3b5c0f8a3b5c0f8a3b5c0f8a3b]
 ? 0xffffffffc03ed000
 do_one_initcall+0x59/0x220
RIP: 0033:0x47fbe9
 </TASK>
---[ end trace 0000000000000000 ]---
RIP: 0010:put+0x5/0x12 [crash_mod]`;
const STACK = ["BUG: kernel NULL pointer dereference, address: 0000000000000008; Oops: 0002 [#1] PREEMPT SMP PTI", "put+5 crash_mod.ko", "choose+23 crash_mod.ko", "do_one_initcall+89 vmlinux"];

test("the calls start where the kernel stopped, without the addresses that it only found on the stack", () => {
  expect(read(LOG)).toEqual([STACK]);
  const [stack] = readCrashLog(LOG);
  expect(stack!.frames.map(({ isExact }) => isExact)).toEqual([true, false, false]);
  expect(stack!.frames[1]!.module!.buildId).toBe("5c0f8a3b".repeat(5));
});

test("dmesg and the journal write something before each line", () => {
  for (const prefix of ["[   12.345678] ", "[   12.345678][  T123] ", "<4>[   12.345678] ", "Dec 24 10:00:00 box kernel: "]) expect(read(LOG.replaceAll(/^/gm, prefix))).toEqual([STACK]);
});

test("a log can have the crash of a program and one of the kernel", () => {
  const program = "[    1.0] crash[63]: segfault at 8 ip 000055555555520d sp 00007ffe error 6 in crash[120d,555555555000+1000]";
  expect(readCrashLog(`${program}\n${LOG}`).map(({ frames }) => frames.length)).toEqual([1, 3]);
});
