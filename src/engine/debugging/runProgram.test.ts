import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { qemu, serverCommand, SMALL } from "../../debugger/testServer.ts";
import { hex } from "../../shared/index.ts";
import { afterPrologue } from "./afterPrologue.ts";
import { LibraryStore } from "./libraryStore.ts";
import { qemuProgram, readServer } from "./qemuServer.ts";
import { runProgram } from "./runProgram.ts";
import { open, openProgram } from "./testProgram.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(folder, { recursive: true }));

test("a program gives each stop with what it has, and what it wrote at the end", async () => {
  const log = join(folder, "log");
  const small = await openProgram(SMALL);
  const start = small.functions.addresses(0, 100).find((at) => small.names.ofFunction(at) === "twice")!;
  const ready = afterPrologue(small, start);
  const places = [start, ready];
  const stops = await runProgram(small, SMALL, serverCommand("qemu-run", log, qemu("small")), async () => null, new LibraryStore(folder), { places, reads: [{ text: "rsp", size: 4 }, { text: "nothing", size: 4 }], stops: 9, seconds: 60 }, () => {});
  if ("problem" in stops) throw new Error(stops.problem);
  while (!(await Bun.file(log).exists())) await Bun.sleep(20);
  // The first instruction of the function still has old bytes in the place of the argument.
  expect(stops.map(({ at, variables }) => ({ at, variables }))).toEqual([
    { at: hex(start), variables: ["number = (not set yet)"] }, { at: hex(ready), variables: ["number = 1"] },
    { at: hex(start), variables: ["number = (not set yet)"] }, { at: hex(ready), variables: ["number = 2"] },
    { at: null, variables: [] },
  ]);
  const [first] = stops;
  expect(first!.calls.slice(0, 2)).toEqual([`twice  ${hex(start)}`, expect.stringMatching(/^_start\+0x/)]);
  expect(first!.registers).toContain("rdi = 0x1");
  expect(first!.memory).toEqual([expect.stringMatching(/^rsp = 0x[0-9a-f]+: (?:[0-9a-f]{2} ){4} .{4}$/), "nothing: it is not a register or an address"]);
  expect(stops.at(-1)).toMatchObject({ stopped: "it ended with 6", output: expect.arrayContaining(["ready"]) });
});

test("qemu has the arguments of the program, and any other text is a server", () => {
  expect(readServer("qemu a 'b c'", open.image, "/x/a.out", [])).toEqual({ path: "/x/a.out", words: "a 'b c'", input: null, loader: "/lib64/ld-linux-x86-64.so.2", system: null });
  expect(readServer("qemu-x86_64 a", open.image, "/x/a.out", [])).toBe("qemu-x86_64 a");
  expect(readServer("box:5000", open.image, "/x/a.out", [])).toBe("box:5000");
  expect(qemuProgram(open.image, "/x/a.out", [folder]).system).toBeNull(); // it does not have the loader
});
