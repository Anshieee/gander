import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startEmulator } from "../../emulator/index.ts";
import { CoreSession } from "../crash/core/coreSession.ts";
import { openProgram } from "../debugging/testProgram.ts";
import { EmulationSession } from "../emulation/emulationSession.ts";
import type { VariableRow } from "./callVariables.ts";
import type { Run, RunView } from "./run.ts";

const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/core");
const channel = startEmulator();
const isBuilt = !("problem" in channel);
if (isBuilt) channel.close();
const emulatorTest = test.skipIf(!isBuilt);

let folder: string;
/** The same program without the optimizer, and with it. */
const cores = new Map<string, { run: Run; view: RunView }>();
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "gander-locals-"));
  for (const name of ["locals-o0", "locals-o2"]) {
    const path = join(FIXTURES, name);
    await writeFile(join(folder, name), Bun.gunzipSync(await Bun.file(`${path}.core.gz`).bytes()));
    const started = await CoreSession.start(await openProgram(path), path, join(folder, name), async (module) => (module.path.endsWith(name) ? path : null));
    if ("problem" in started) throw new Error(started.problem);
    cores.set(name, started);
  }
});
afterAll(() => rm(folder, { recursive: true }));

const linesOf = (rows: readonly VariableRow[] | null) => rows!.map(({ depth, text }) => "  ".repeat(depth) + text.map(({ text }) => text).join(""));
async function variablesOf(name: string, call: number, opened: readonly string[] = [], columns = 60) {
  return cores.get(name)!.run.variables({ call, opened, columns });
}

// The values are those of gdb, in locals-o0.txt and locals-o2.txt.
test("each call has its arguments and variables, and not those of the blocks where it is not", async () => {
  expect(cores.get("locals-o0")!.view.calls.map(({ where }) => where.replace(/\+.*/, ""))).toEqual(["stop", "relay", "fail", "walk", "walk", "walk", "main", "libc.so.6"]);
  expect(linesOf(await variablesOf("locals-o0", 0))).toEqual(["number = 117", 'text = "four"', "where = 0x10"]);
  expect(linesOf(await variablesOf("locals-o0", 2))).toEqual(["where = 0x10", "pair = { .first = 1, .second = 3.5 }", "ratio = 10.5", "letter = 'q'", "count = 116"]);
  expect(linesOf(await variablesOf("locals-o0", 3))).toEqual(["item = 0x7ffe3e457050", "depth = 0", "here = { .y = -8 }", "result = -135030448", "pair = { .first = 1, .second = 3.5 }", "depth = 99"]);
  expect(linesOf(await variablesOf("locals-o0", 5))).toEqual(["item = 0x7ffe3e457050", "depth = 2", "here = { .x = 4, .y = -8 }", "result = -135030688"]);
  expect(await variablesOf("locals-o0", 7)).toBeNull(); // libc has no debug information here
});

test("a variable with parts opens, and its rows have their place in the memory", async () => {
  const rows = (await variablesOf("locals-o0", 6, ["2", "2.1"]))!;
  expect(linesOf(rows)).toEqual([
    "argc = 1", "argv = 0x7ffe3e457668", "item = ", '  .name = "the item"', "  .at = {", "    .x = 7", "    .y = -8",
    expect.stringMatching(/^ {2}\.scores = \{ \[1\] = 1, 2, 3.* \/\* \+\d+ \*\/ \}$/), "  .next = 0x7ffe3e457050", "constant = 42", 'text = "some text"', "total = 32766",
  ]);
  expect(rows.slice(2, 7).map(({ path, isOpen, at }) => [path, isOpen, at])).toEqual([
    ["2", true, "0x7ffe3e457050"], ["2.line 0", null, "0x7ffe3e457050"], ["2.1", true, "0x7ffe3e457058"], ["2.line 2", null, "0x7ffe3e457058"], ["2.line 3", null, "0x7ffe3e45705c"],
  ]);
  const long = linesOf(await variablesOf("locals-o0", 6, ["2", "2.2"]));
  expect(long.at(-4)).toBe("  /* +105 lines */");
});

test("code of the optimizer has values in registers, in the debug information and in the caller", async () => {
  expect(linesOf(await variablesOf("locals-o2", 1))).toEqual(["ratio = 10.5", "letter = 'q'", "where = 0x10", "pair = (optimized out)", "count = 116"]);
  // `item` is a parameter that the compiler took away, and only the call in main says its value.
  expect(linesOf(await variablesOf("locals-o2", 2))).toEqual([
    "depth = (optimized out)", "item = 0x7ffd82ea18d0", "here = (optimized out)", "result = (optimized out)", "pair = (optimized out)", "depth = 99",
  ]);
  expect((await variablesOf("locals-o2", 1))!.map(({ at }) => at !== null)).toEqual([true, false, false, false, true]);
});

test("a function that another one jumped to does not show the arguments of the other one", async () => {
  // fail called relay with 0x10 in the first register, and relay jumped to stop with another number there.
  expect(cores.get("locals-o2")!.view.calls.slice(0, 2).map(({ where }) => where.replace(/\+.*/, ""))).toEqual(["stop", "fail"]);
  expect(linesOf(await variablesOf("locals-o2", 0))).toEqual(["number = (optimized out)", "text = (optimized out)", "where = 0x10"]);
});

emulatorTest("a step says which variables changed", async () => {
  const path = join(FIXTURES, "locals-o0");
  const open = await openProgram(path);
  const started = await EmulationSession.start(open, path, open.names.find("relay")[0]!, "0x5 6", []);
  if ("problem" in started) throw new Error(started.problem);
  const { run } = started;
  const read = async () => (await run.variables({ call: 0, opened: [], columns: 60 }))!;
  expect((await read()).some(({ changed }) => changed)).toBe(false);
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) {
    await run.resume({ kind: "step" });
    const rows = await read();
    seen.push(...linesOf(rows.filter(({ changed }) => changed)));
  }
  expect(seen).toContain("number = 6");
  expect(seen).toContain("where = 5");
  await run.stop();
});
