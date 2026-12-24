import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { imageName } from "../../debugger/qemu/startQemu.ts";
import { FORKS, SERVICE } from "../../debugger/testServer.ts";
import { afterPrologue } from "./afterPrologue.ts";
import { LibraryStore } from "./libraryStore.ts";
import { qemuProgram } from "./qemuServer.ts";
import { runProgram } from "./runProgram.ts";
import { openProgram } from "./testProgram.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(folder, { recursive: true }));

// A recording has the words of one process. This needs the real QEMU, which `gander run` builds the first time.
const hasQemu = Bun.which("docker") !== null && (await Bun.$`docker image inspect ${await imageName()}`.quiet().nothrow()).exitCode === 0;

/** Each stop, with the number of its process from the first one that is there. */
async function run(words: string, stops: number, seconds: number, program = FORKS) {
  const open = await openProgram(program);
  const places = [{ text: "work", address: afterPrologue(open, open.names.find("work")[0]!) }];
  const found = await runProgram(open, program, await qemuProgram(open.image, program, [], { words }), async () => null, new LibraryStore(folder), { places, condition: null, reads: [], stops, seconds }, () => {});
  if ("problem" in found) throw new Error(found.problem);
  const numbers = [...new Set(found.map(({ process }) => process))];
  return found.map(({ process, stopped, variables, threads, notes }) => ({ process: numbers.indexOf(process), stopped, variables: variables.filter((text) => text.startsWith("number")), threads: threads.length, notes }));
}

test.skipIf(!hasQemu)("run stops in all the processes that a program makes, and says which one crashed", async () => {
  const stop = { threads: 0, notes: [] };
  expect(await run("c", 9, 20)).toMatchObject([
    { ...stop, process: 0, stopped: "it is paused", variables: ["number = 1"] },
    { ...stop, process: 1, stopped: "it is paused", variables: ["number = 2"] },
    { ...stop, process: 1, stopped: "SIGSEGV" },
    { ...stop, process: 1, stopped: "SIGSEGV ended it" },
    { ...stop, process: 2, stopped: "it is paused", variables: ["number = 3"] },
    { ...stop, process: 2, stopped: "it ended with 6" },
  ]);
}, 30_000);

test.skipIf(!hasQemu)("a process goes on after the one that made it, and the time ends all of them", async () => {
  const late = "gander ended it after 2 s. --seconds gives it more";
  const [daemon, both] = await Promise.all([run("d", 9, 2), run("w", 9, 2)]);
  expect(daemon).toMatchObject([
    { process: 0, stopped: "it ended with 0" }, { process: 1, variables: ["number = 4"] }, { process: 1, stopped: "it was stopped while it ran", threads: 0, notes: [late] },
  ]);
  expect(both).toHaveLength(3); // both stop at `work`, and at the end there is one line for the other
  expect(both[2]).toMatchObject({ stopped: "it was stopped while it ran", threads: 1, notes: [late] });
}, 30_000);

test.skipIf(!hasQemu)("the debugger stays when a program closes all descriptors, or ends all the other processes", async () => {
  const [closes, kills] = await Promise.all([run("c", 9, 20, SERVICE), run("k", 9, 20, SERVICE)]);
  expect(closes.filter(({ stopped }) => stopped === "it is paused").map(({ variables }) => variables[0]).sort()).toEqual(["number = 1", "number = 2", "number = 3"]);
  expect(closes.at(-1)).toMatchObject({ stopped: "it ended with 0", notes: [] });
  expect(kills.map(({ stopped, variables }) => variables[0] ?? stopped)).toEqual(["number = 0", "number = 1", "it ended with 0"]);
}, 30_000);

test.skipIf(!hasQemu)("a signal that comes while the program is stopped does not repeat or hide a stop", async () => {
  const stops = await run("t", 50, 20, SERVICE);
  expect(stops.map(({ stopped, variables }) => variables[0] ?? stopped)).toEqual([...Array.from({ length: 20 }, (_, number) => `number = ${number}`), "it ended with 0"]);
}, 30_000);
