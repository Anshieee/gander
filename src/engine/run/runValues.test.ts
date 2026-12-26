import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CoreSession } from "../crash/core/coreSession.ts";
import { startEmulator } from "../../emulator/index.ts";
import { openProgram } from "../debugging/testProgram.ts";
import { EmulationSession } from "../emulation/emulationSession.ts";
import type { OpenImage } from "../openImage.ts";
import type { ValuePage } from "../session/rows.ts";
import type { Run } from "./run.ts";

const FIXTURES = join(import.meta.dir, "../../../tests/fixtures");
const PROGRAM = join(FIXTURES, "core/values");
/** What gdb says about the same core dump. */
const expected = (await Bun.file(join(FIXTURES, "core/values.txt")).text()).split("\n").map((line) => line.replace(/^\$\d+ = /, ""));
const program = await openProgram(PROGRAM);
const channel = startEmulator();
const isBuilt = !("problem" in channel);
if (isBuilt) channel.close();
const emulatorTest = test.skipIf(!isBuilt);

let folder: string;
let core: Run;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "gander-values-"));
  await writeFile(join(folder, "core"), Bun.gunzipSync(await Bun.file(join(FIXTURES, "core/values.core.gz")).bytes()));
  core = await openCore("core");
});
async function openCore(name: string): Promise<Run> {
  const started = await CoreSession.start(program, PROGRAM, join(folder, name), async ({ path }) => (path.endsWith("/values") ? PROGRAM : null));
  if ("problem" in started) throw new Error(started.problem);
  return started.run;
}
afterAll(() => rm(folder, { recursive: true }));

async function pageOf(run: Run, open: OpenImage, name: string): Promise<ValuePage | null> {
  const [variable] = open.names.find(name);
  return run.value({ variable: variable!, opened: [], around: 0, margin: 200, columns: 60 });
}
const linesOf = ({ rows }: ValuePage) => rows.map(({ text }) => text.map(({ text }) => text).join(""));
const inCore = async (name: string) => (await pageOf(core, program, name))!;

test("a variable has the value of the memory, as gdb gives it", async () => {
  expect(linesOf(await inCore("name"))).toEqual(['"written while it ran"']); // the file has another text
  expect(expected[0]).toStartWith('"written while it ran"');
  expect(linesOf(await inCore("counts"))).toEqual(["[0] = 1", "[1] = 2", "[2] = 0", "[3] = 77"]);
  expect(expected[5]).toBe("{1, 2, 0, 77}");
  expect(linesOf(await inCore("grid"))[99]).toBe("[99] = { [98] = 5 }");
  expect(linesOf(await inCore("untouched"))).toEqual(["7"]);
  expect(await inCore("counts")).toMatchObject({ isLive: true, declaration: "int counts[4]" });
});

test("a pointer goes to a place of the file, or to an address of the memory", async () => {
  const [, next, , item] = expected.map((line) => /0x[0-9a-f]+(?=, make)|(?<=\) )0x[0-9a-f]+/.exec(line)?.[0]);
  const make = /make = (0x\w+)/.exec(expected[1]!)![1]!;
  const first = await inCore("first");
  expect(linesOf(first)).toEqual([".id = -3", '.name = "constant"', `.next = ${next}`, `.make = libc.so.6+0x${make.slice(-5)}`, ".weight = 0.5"]);
  expect(first.rows.map(({ text }) => text.at(-1)!).map(({ goesTo, inRun }) => [goesTo !== null, inRun])).toEqual([[false, null], [true, null], [false, next!], [false, make], [false, null]]);
  expect((await inCore("list")).rows[0]!.text).toEqual([{ kind: "address", text: item!, goesTo: null, inRun: item! }]);
  expect((await inCore("text")).rows[0]!.text).toMatchObject([{ kind: "symbol", text: "name", goesTo: { kind: "value" } }]);
  expect((await inCore("wrong")).rows[0]!.text).toEqual([{ kind: "number", text: "0x18", goesTo: null, inRun: null }]); // there is no memory
});

test("only the start of a long text is read", async () => {
  expect(linesOf(await inCore("large"))[0]).toMatch(/^"x{46}" \/\* \+4050 or more \*\/$/);
});

test("a value that the dump does not have is not a zero", async () => {
  await writeFile(join(folder, "cut"), (await Bun.file(join(folder, "core")).bytes()).subarray(0, 0x3000)); // the notes, without the memory
  const page = (await (await openCore("cut")).value({ variable: program.names.find("grid")[0]!, opened: ["99"], around: 200, margin: 200, columns: 60 }))!;
  expect(linesOf(page).at(-2)).toBe("[99] = (not in memory)");
});

emulatorTest("a function in the emulator changes its variables, and not those of the file", async () => {
  const path = join(FIXTURES, "elf/values.so");
  const open = await openProgram(path);
  const started = await EmulationSession.start(open, path, open.names.find("count")[0]!, "", []);
  if ("problem" in started) throw new Error(started.problem);
  const { run } = started;
  const local = open.debug.functions.flatMap(({ locals }) => locals).find(({ name }) => name === "calls")!.places[0]!.place;
  if (local.kind !== "address") throw new Error("the variable is always in the same place");
  const calls = async () => linesOf((await run.value({ variable: local.address, opened: [], around: 0, margin: 10, columns: 60 }))!);
  expect(await calls()).toEqual(["5"]);
  await run.resume({ kind: "run" });
  expect(await calls()).toEqual(["6"]);
  // The program sees another address, and the screen has the one of the file everywhere.
  expect(linesOf((await pageOf(run, open, "chosen"))!)).toEqual(["table[13]"]);
  expect((await pageOf(run, open, "chosen"))!.rows[0]!.text[0]!.goesTo).toMatchObject({ kind: "value", line: 13 });
  expect(linesOf((await pageOf(run, open, "sized"))!)[0]).toBe('[0] = "hello"');
  await run.stop();
});
