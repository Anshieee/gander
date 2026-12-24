import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { address } from "../../shared/index.ts";
import { CoreSession } from "../crash/core/coreSession.ts";
import { openProgram } from "../debugging/testProgram.ts";
import type { ValuePage } from "../session/rows.ts";
import { LibraryRun } from "./libraryRun.ts";
import type { Run } from "./run.ts";

const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/core");
const LIBRARY = join(FIXTURES, "libstate.so");
/** What gdb says about the same core dump. */
const expected = await Bun.file(join(FIXTURES, "state.txt")).text();
const open = await openProgram(LIBRARY);

let folder: string;
let run: Run;
let library: LibraryRun;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "gander-library-"));
  await writeFile(join(folder, "core"), Bun.gunzipSync(await Bun.file(join(FIXTURES, "stateful.core.gz")).bytes()));
  const path = join(FIXTURES, "stateful");
  const started = await CoreSession.start(await openProgram(path), path, join(folder, "core"), async (module) => (/state/.test(module.path) ? join(FIXTURES, basename(module.path)) : null));
  if ("problem" in started) throw new Error(started.problem);
  run = started.run;
  library = new LibraryRun(open, LIBRARY, run.shared!);
});
afterAll(() => rm(folder, { recursive: true }));

const linesOf = ({ rows }: ValuePage) => rows.map(({ text }) => text.map(({ text }) => text).join(""));
const valueOf = async (name: string) => linesOf((await library.value(1, { variable: open.names.find(name)[0]!, opened: [], around: 0, margin: 50, columns: 60 }))!);
const inGdb = (pattern: RegExp) => pattern.exec(expected)![1]!;

test("a variable of a library has the value of the process, as gdb gives it", async () => {
  expect(await valueOf("counts")).toEqual(["[0] = 5", "[1] = 0", "[2] = 42"]);
  expect(expected).toContain("$4 = {5, 0, 42}");
  expect(await valueOf("last")).toEqual([inGdb(/\$2 = .*(0x\w+)/)]);
});

test("a library uses the variable of the program when the linker copied it there", async () => {
  expect(await valueOf("first")).toEqual([".id = 1", '.name = "in memory"', `.next = ${inGdb(/\$1 = .*next = (0x\w+)/)}`]);
  expect(await valueOf("owner")).toEqual(["main"]); // only the engine of the program knows this name
  expect(expected).toMatch(/\$5 = .* <main>/);
});

test("a call in a library has its arguments and local variables", async () => {
  const rows = await library.variables(1, { call: 0, opened: [], columns: 60 });
  const made = inGdb(/made = (0x\w+)/);
  expect(rows!.map(({ text }) => text.map(({ text }) => text).join(""))).toEqual(["from = first", "times = 42", `made = ${made}`, "nowhere = 8"]);
  expect(await library.variables(1, { call: 1, opened: [], columns: 60 })).toBeNull(); // the program has this one
});

test("the process is asked again only after it stops again", async () => {
  let path = "/other";
  let count = 5;
  const late = new LibraryRun(open, LIBRARY, { stop: () => run.shared!.stop(path), regions: () => run.shared!.regions(), bytes: async (_, size) => new Uint8Array(size).fill(count), texts: (at) => run.shared!.texts(at) });
  const read = async (stop: number) => {
    const page = await late.value(stop, { variable: open.names.find("counts")[0]!, opened: [], around: 0, margin: 50, columns: 60 });
    return page && linesOf(page)[0];
  };
  expect(await read(1)).toBeNull();
  path = LIBRARY;
  expect(await read(1)).toBeNull();
  expect(await read(2)).toBe(`[0] = ${0x05050505}`);
  count = 6;
  expect(await read(2)).toBe(`[0] = ${0x05050505}`);
  expect(await read(3)).toBe(`[0] = ${0x06060606}`);
  const { module: { start, end } } = (await run.shared!.stop(LIBRARY))!;
  expect([start - 1n, start, end].map((at) => late.toFile(at))).toEqual([null, address(0n), null]);
});
