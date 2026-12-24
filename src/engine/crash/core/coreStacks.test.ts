import { afterAll, beforeAll, expect, test } from "bun:test";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readStacks } from "../readStacks.ts";

const FIXTURES = join(import.meta.dir, "../../../../tests/fixtures/core");
const PROGRAM = join(FIXTURES, "program");
let folder: string;
let core: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "gander-core-"));
  core = join(folder, "core");
  await writeFile(core, Bun.gunzipSync(await Bun.file(join(FIXTURES, "program.core.gz")).bytes()));
});
afterAll(() => rm(folder, { recursive: true }));

async function read(program: string) {
  const stacks = await readStacks(core, program, []);
  if ("problem" in stacks) throw new Error(stacks.problem);
  return stacks;
}

test("a core dump gives the same calls as gdb, through a library and the handler of a signal", async () => {
  const [stack, ...others] = await read(PROGRAM);
  expect(others).toEqual([]);
  expect(stack!.title).toBe("SIGSEGV at 0x20, which is not in memory");
  const lines = (await Bun.file(join(FIXTURES, "expected.txt")).text()).split("\n").filter((line) => line.startsWith("#")).slice(1); // gdb writes the first one two times
  expect(stack!.frames).toHaveLength(lines.length);
  for (const [i, line] of lines.entries()) {
    const { pc, name } = stack!.frames[i]!;
    if (line.includes("<signal handler called>")) expect(name).toBe("restore");
    else expect(line).toContain(pc!.toString(16).padStart(16, "0"));
  }
  expect(stack!.frames.filter(({ isExact }) => isExact).map(({ index }) => index)).toEqual([0, 2, 3]);
  expect(stack!.frames[5]).toMatchObject({ name: "walk", module: { path: "/tmp/fx/libwalk.so", offset: { from: "memory", value: 0x1035n } } });
});

test("without the file of a library, the calls end there and the title says which file it is", async () => {
  const program = join(folder, "renamed"); // the build ID says that it is the same one
  await cp(PROGRAM, program);
  const [stack] = await read(program);
  expect(stack!.frames).toHaveLength(3);
  expect(stack!.title).toEndWith("The next calls need the file libwalk.so");
});
