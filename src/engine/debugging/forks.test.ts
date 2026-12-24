import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { imageName } from "../../debugger/qemu/startQemu.ts";
import { FORKS } from "../../debugger/testServer.ts";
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
async function run(words: string, stops: number, seconds: number) {
  const open = await openProgram(FORKS);
  const places = [{ text: "work", address: afterPrologue(open, open.names.find("work")[0]!) }];
  const found = await runProgram(open, FORKS, await qemuProgram(open.image, FORKS, [], { words }), async () => null, new LibraryStore(folder), { places, condition: null, reads: [], stops, seconds }, () => {});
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
