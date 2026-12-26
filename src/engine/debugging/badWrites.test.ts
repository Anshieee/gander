import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseStop } from "../../debugger/stop.ts";
import { hasImage } from "../../debugger/qemu/startQemu.ts";
import { HEAP, serverCommand, STORES } from "../../debugger/testServer.ts";
import type { Condition } from "./condition.ts";
import { LibraryStore } from "./libraryStore.ts";
import { qemuProgram } from "./qemuServer.ts";
import { type ProgramStop, runProgram } from "./runProgram.ts";
import { openProgram } from "./testProgram.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(folder, { recursive: true }));

// This needs the real QEMU, which `gander run` builds the first time.
const hasQemu = await hasImage();

/** The stops of the program `heap`. `words`: the first letter says what it does. */
async function run(words: string, condition: Condition | null = null): Promise<ProgramStop[]> {
  const open = await openProgram(HEAP);
  const stops = await runProgram(open, HEAP, await qemuProgram(open.image, HEAP, [], { words }), async () => null, new LibraryStore(folder), { places: [], badWrites: true, condition, reads: [], stops: 50, seconds: 40 }, () => {});
  if ("problem" in stops) throw new Error(stops.problem);
  return stops;
}

const texts = (stops: readonly ProgramStop[]) => stops.map(({ stopped }) => stopped.replace(/ at 0x[0-9a-f]+/, ""));
const END = "it ended with 0";

test.skipIf(!hasQemu)("a loop that writes after its block stops once, with who got the block", async () => {
  const stops = await run("a");
  expect(texts(stops)).toEqual(["it writes 1 byte, right after the 24 bytes that malloc gave", END]);
  expect(stops[0]!.calls[0]!.where).toStartWith("fill+");
  expect(stops[0]!.block).toMatchObject({ size: 24n, givenTo: expect.stringMatching(/^make\+/), freedBy: null });
}, 60_000);

test.skipIf(!hasQemu)("a write to a block that is free says who freed it", async () => {
  const stops = await run("f");
  expect(texts(stops)).toEqual(["it writes 1 byte, in 100 bytes that are free already", END]);
  expect(stops[0]!.block!.freedBy).toStartWith("drop+");
}, 60_000);

test.skipIf(!hasQemu)("a write before the block, one of libc and one of the system count too", async () => {
  expect(texts(await run("b"))).toEqual(["it writes 1 byte, 1 byte before the 64 bytes that malloc gave", END]);
  expect(texts(await run("l hello"))).toEqual(["it writes 1 byte, right after the 5 bytes that malloc gave", END]);
  expect(texts(await run("s"))).toEqual(["the call read of the system wrote 3 bytes, right after the 16 bytes that malloc gave", END]);
}, 90_000);

test.skipIf(!hasQemu)("a process that fork made knows the blocks from before", async () => {
  const stops = await run("p");
  expect(texts(stops)).toEqual(["it writes 1 byte, right after the 24 bytes that malloc gave", END]);
  expect(stops[0]!.process).not.toBe(stops[1]!.process);
}, 60_000);

test.skipIf(!hasQemu)("a program without mistakes does not stop, also with threads and all the functions of the heap", async () => {
  const stops = await run("g");
  expect(texts(stops)).toEqual([END]);
  expect(stops[0]!.notes).toEqual(["it did not write next to a block of malloc, or in one that is free"]);
}, 60_000);

test.skipIf(!hasQemu)("a crash that is not at a block is not proof of a good heap", async () => {
  const stops = await run("");
  expect(texts(stops)).toEqual(["SIGSEGV", "SIGSEGV ended it"]);
  expect(stops.at(-1)!.notes.at(-1)).toStartWith("so the crash is far from every block");
}, 60_000);

test.skipIf(!hasQemu)("the condition also chooses the bad writes", async () => {
  const stops = await run("a", async () => false);
  expect(texts(stops)).toEqual([END]);
  expect(stops[0]!.notes[0]).toStartWith("--if left out 1 stop");
}, 60_000);

test("a program without malloc says it", async () => {
  const open = await openProgram(STORES);
  const server = serverCommand("stores", join(folder, "log"), "env -i gdbserver - ./stores");
  const answer = await runProgram(open, STORES, server, async () => null, new LibraryStore(folder), { places: [], badWrites: true, condition: null, reads: [], stops: 1, seconds: 10 }, () => {});
  expect((answer as { problem: string }).problem).toContain("does not find malloc");
});

test("the stop has the nearest block, or none", () => {
  expect(parseStop("T05thread:01;gander.heap:4052b8,1,4052a0,18,1,401210,401220;syscall_return:0;").reason).toEqual({
    kind: "badWrite", address: 0x4052b8n as never, size: 1, call: 0, block: { at: 0x4052a0n as never, size: 24n, isFree: true, givenTo: 0x401210n as never, freedBy: 0x401220n as never },
  });
  expect(parseStop("T05thread:01;gander.heap:4052b8,8;").reason).toMatchObject({ size: 8, block: null, call: null });
});
