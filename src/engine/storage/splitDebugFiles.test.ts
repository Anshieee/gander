import { afterAll, beforeAll, expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadImage } from "../../loaders/index.ts";
import { readAllDebugInfo } from "./splitDebugFiles.ts";

// Built from split.cpp, with a .dwo file for each unit in version 4 and one .dwp file in version 5.
const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/corpus");
let folder: string;
beforeAll(async () => { folder = await mkdtemp(join(tmpdir(), "gander-split-")); });
afterAll(() => rm(folder, { recursive: true }));

async function read(program: string) {
  const bytes = await Bun.file(program).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const { functions, globals, types, missingFiles, diagnostics } = await readAllDebugInfo(program, loaded.image, bytes);
  return {
    functions: functions.map(({ name, declared, locals }) => [name, declared?.line, ...locals.map((local) => local.name)]),
    globals: globals.map(({ name }) => name),
    records: [...types.ids].flatMap((id) => { const type = types.get(id); return type.kind === "struct" ? [`${type.name}: ${type.members.length}`] : []; }),
    missing: missingFiles.map(({ name }) => name),
    problems: diagnostics.map(({ problem }) => problem),
  };
}

test.each(["split-4.so", "split-5.so"])("%s has its debug information in other files", async (name) => {
  expect(await read(join(FIXTURES, name))).toEqual({
    functions: [["lists::length", 7, "count"], ["other", 4, "calls"]],
    globals: ["total"],
    records: ["Shared: 2"], // both units have it
    missing: [], problems: [],
  });
});

test("a program without one of its files has the rest, and says which one is missing", async () => {
  const at = await mkdir(join(folder, "alone"), { recursive: true }) ?? folder;
  await copyFile(join(FIXTURES, "split-4.so"), join(at, "split-4.so"));
  await copyFile(join(FIXTURES, "split-4.OTHER.dwo"), join(at, "split-4.OTHER.dwo"));
  // It has the name of the other one, and not its number.
  await copyFile(join(FIXTURES, "split-4.OTHER.dwo"), join(at, "split-4.FIRST.dwo"));
  const { functions, missing, problems } = await read(join(at, "split-4.so"));
  expect(functions).toEqual([["other", 4, "calls"]]);
  expect(missing).toEqual(["split-4.FIRST.dwo"]);
  expect(problems).toContain("1 of 2 units have their functions in separate .dwo files that gander did not find");
});

test("a .dwp file of another build gives no functions", async () => {
  const at = await mkdir(join(folder, "other"), { recursive: true }) ?? folder;
  await copyFile(join(FIXTURES, "split-4.so"), join(at, "split-4.so"));
  await copyFile(join(FIXTURES, "split-5.so.dwp"), join(at, "split-4.so.dwp"));
  expect(await read(join(at, "split-4.so"))).toMatchObject({ functions: [], problems: ["a .dwo or .dwp file is not from this build of the program", "2 of 2 units have their functions in separate .dwo files that gander did not find"] });
});
