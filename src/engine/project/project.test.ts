import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, readFile, rename as move, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { address } from "../../shared/index.ts";
import { type Author, rename } from "../edits/edit.ts";
import type { Edits } from "../edits/edits.ts";
import { declare, include, loadDeclarations } from "../declarations/declare.ts";
import type { Folders } from "../storage/folders.ts";
import { openFile, readEdits } from "../storage/openFile.ts";
import { addFiles } from "./addFiles.ts";
import { fileStates } from "./fileStates.ts";
import { filesNamed, findProject, makeProject, openProject, type Project, removeFile } from "./project.ts";

const temporary = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(temporary, { recursive: true }));
const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/elf");
const NOTHING = { libraries: [], headers: [], macros: [] };
const USER: Author = { by: "user", reason: null };
const TWICE = address(0x15e0n);

const good = <T>(result: T | { problem: string }): T => {
  if (typeof result === "object" && result !== null && "problem" in result) throw new Error(result.problem);
  return result as T;
};

/** A project with values.so in rootfs, in a folder for each test. */
async function start(name: string) {
  const folder = join(temporary, name, "router");
  const folders: Folders = { data: join(temporary, name, "data"), cache: join(temporary, name, "cache") };
  await mkdir(join(folder, "rootfs"), { recursive: true });
  const file = join(folder, "rootfs/values.so");
  await copyFile(join(FIXTURES, "values.so"), file);
  const project = good(makeProject(folder, NOTHING));
  const add = async (paths: readonly string[], copy = false) => good(await addFiles(project, paths, NOTHING, copy, folders));
  return { folder, folders, file, add, project: () => good(openProject(folder)) };
}

const open = async (path: string, folders: Folders, project: Project | null) => good(await openFile(path, folders, project)).image;
const namesIn = ({ names }: Edits) => [...names.values()].map(({ value }) => value);

test("a file brings its edits to the project, and from then on both are apart", async () => {
  const { folders, file, add, project } = await start("edits");
  const outside = await open(file, folders, null);
  rename(outside, TWICE, "before", USER);
  rename(outside, TWICE, "undone", USER);
  outside.edits.undo("user");
  expect((await add([file])).added).toMatchObject([{ as: "added", edits: 1, copied: 1 }]);
  const inside = await open(file, folders, project());
  expect(inside.edits.history.map(({ value, undone, time }) => [value, undone, time])).toEqual(outside.edits.history.map(({ value, undone, time }) => [value, undone, time]));

  rename(inside, TWICE, "in_project", USER);
  expect(namesIn(await readEdits(file, folders))).toEqual(["before"]);
  expect((await add([file])).added).toMatchObject([{ as: "alreadyThere", edits: 2, copied: 0 }]);
  good(removeFile(project(), project().files[0]!));
  expect((await readEdits(file, folders, project())).refusal).toContain("is not in the project");
  await add([file]);
  expect(namesIn(await readEdits(file, folders, project()))).toEqual(["in_project"]);
});

test("a file outside of the project can be read and not edited", async () => {
  const { folders, project } = await start("outside");
  const { edits } = await open(join(FIXTURES, "network.so"), folders, null);
  edits.add({ ...USER, kind: "comment", address: TWICE, value: "mine" });
  const image = await open(join(FIXTURES, "network.so"), folders, project());
  expect(image.edits.comments.get(TWICE)!.value).toBe("mine");
  for (const result of [rename(image, address(0x1810n), "other", USER), image.edits.undo("user"), image.edits.redo("user")]) expect(result).toEqual({ problem: expect.stringContaining("gander project add") });
});

test("a file that changed has the edits of its version, and one that moved is known", async () => {
  const { folder, folders, file, add, project } = await start("versions");
  await add([file]);
  rename(await open(file, folders, project()), TWICE, "old_version", USER);
  await copyFile(join(FIXTURES, "network.so"), file);
  expect(await fileStates(project())).toMatchObject([{ state: "changed", edits: 1 }]);
  expect((await readEdits(file, folders, project())).refusal).toContain("it changed after it was added");
  expect((await add([file])).added).toMatchObject([{ as: "newVersion", edits: 0 }]);
  expect(project().files[0]!.earlier).toHaveLength(1);
  await copyFile(join(FIXTURES, "values.so"), file);
  expect((await add([file])).added).toMatchObject([{ as: "newVersion", edits: 1 }]);
  expect(project().files[0]!.earlier).toHaveLength(1); // only the other one

  await move(file, join(folder, "moved.so"));
  expect(await fileStates(project())).toMatchObject([{ state: "notFound" }]);
  expect((await add([join(folder, "moved.so")])).added).toMatchObject([{ as: "newPath", edits: 1 }]);
  expect(project().files).toHaveLength(1);
});

test("a copy goes inside, takes the place of the file outside, and never replaces another file", async () => {
  const { folder, add, project } = await start("copy");
  const outside = join(temporary, "copy/tool.so");
  await copyFile(join(FIXTURES, "network.so"), outside);
  await add([outside]);
  expect(project().files[0]!.path).toEndWith("/copy/tool.so");
  await add([outside], true);
  expect(project().files.map(({ path }) => path)).toEqual([join(project().folder, "files/tool.so")]);
  await copyFile(join(FIXTURES, "values.so"), outside);
  expect(await add([outside], true)).toMatchObject({ added: [], diagnostics: [{ problem: expect.stringContaining("there is another") }] });
  expect(await readFile(join(folder, "files/tool.so"))).toEqual(await readFile(join(FIXTURES, "network.so")));
});

test("what gander cannot read is left out with its reason, and the others are added", async () => {
  const { file, add } = await start("mixed");
  const script = join(temporary, "mixed/start.sh");
  await writeFile(script, "#!/bin/sh\n");
  expect(await add([script, file, join(temporary, "nothing")])).toMatchObject({ added: [{ as: "added" }], diagnostics: [{ part: script }, { part: join(temporary, "nothing") }] });
});

test("a name is enough when only one file has it", async () => {
  const { folder, file, add, project } = await start("names");
  await mkdir(join(folder, "other"));
  await copyFile(file, join(folder, "other/values.so"));
  await copyFile(file, join(folder, "values.so"));
  await add([file, join(folder, "other/values.so"), join(folder, "values.so")]);
  const named = (name: string) => filesNamed(project(), name).map(({ path }) => path.slice(project().folder.length + 1));
  expect([named("rootfs/values.so"), named("alues.so"), named("values.so")]).toEqual([["rootfs/values.so"], [], ["values.so"]]); // the last one is a whole path
  expect(findProject(join(folder, "rootfs"))).toBe(folder);
});

test("several ganders can add files at the same time", async () => {
  const { folder, project } = await start("together");
  const program = `const { addFiles, openProject } = await import(${JSON.stringify(join(import.meta.dir, "../index.ts"))});
    await addFiles(openProject(process.argv[1]), [process.argv[2]], { libraries: [], headers: [], macros: [] }, false, { data: process.argv[1] + "/none", cache: "" });`;
  const files = ["values.so", "network.so", "cold.so", "entries.so", "frame.so"].map((name) => join(FIXTURES, name));
  expect(await Promise.all(files.map((file) => Bun.spawn([process.execPath, "-e", program, folder, file]).exited))).toEqual([0, 0, 0, 0, 0]);
  expect(project().files.map(({ path }) => path).toSorted()).toEqual(files.toSorted());
});

test("a project that is damaged or hostile gives a problem", async () => {
  const { folder, folders, file, add, project } = await start("hostile");
  await add([file]);
  const saved = await readFile(join(folder, "gander.json"), "utf8");
  for (const text of ["{", "null", "[]", '{"version": 1, "files": [{"path": 1}], "libraries": [], "headers": [], "macros": []}', saved.replace(/"hash": "\w+"/, '"hash": "../../x"'), saved.replace('"macros": []', '"macros": [1]')]) {
    await writeFile(join(folder, "gander.json"), text);
    expect([text, openProject(folder)]).toEqual([text, { problem: expect.stringContaining("is damaged") }]);
  }
  await writeFile(join(folder, "gander.json"), saved.replace('"version": 1', '"version": 2'));
  expect(openProject(folder)).toEqual({ problem: expect.stringContaining("a newer gander wrote") });
  await writeFile(join(folder, "gander.json"), saved);

  rename(await open(file, folders, project()), TWICE, "mine", USER);
  new Database(join(folder, "edits.db")).run("UPDATE edit SET kind = 'program'");
  await expect(readEdits(file, folders, project())).rejects.toThrow("edits.db is damaged");
  await writeFile(join(folder, "edits.db"), "this is not a database, and it is long enough to look like one".repeat(20));
  await expect(readEdits(file, folders, project())).rejects.toThrow("edits.db: ");
  await rm(join(folder, "edits.db"));
  await symlink(join(temporary, "hostile/other.db"), join(folder, "edits.db"));
  expect(openProject(folder)).toEqual({ problem: expect.stringContaining("is not a file") });
});

test.skipIf(!Bun.which("zig"))("the declarations work after the folder moves, also without the compiler", async () => {
  const { folder, folders, file, add, project } = await start("headers");
  await mkdir(join(folder, "include"));
  await writeFile(join(folder, "include/size.h"), "typedef long wide;\n");
  await writeFile(join(folder, "include/point.h"), '#include <size.h>\nstruct point { int x; wide y; };\n');
  await add([file]);
  const image = await open(file, folders, project());
  good(await include(image, join(project().folder, "include/point.h"), { folders: [join(project().folder, "include")], macros: [] }, USER));
  expect(image.edits.types.get('#include "include/point.h"')!.value).toBe('#include "include/point.h" // -I "include"');
  good(await declare(image, "int twice(struct point *p)", TWICE, USER));

  const there = join(temporary, "headers/there");
  await move(folder, there);
  const compiler = process.env.GANDER_CC;
  process.env.GANDER_CC = "/nothing";
  try {
    const moved = await open(join(there, "rootfs/values.so"), folders, good(openProject(there)));
    expect(await loadDeclarations(moved)).toBeNull();
    expect(moved.signatures.textAt(TWICE)).toBe("int twice(point *p)");
  } finally {
    if (compiler === undefined) delete process.env.GANDER_CC;
    else process.env.GANDER_CC = compiler;
  }
  // With the compiler, a new declaration still finds the header.
  const moved = await open(join(there, "rootfs/values.so"), folders, good(openProject(there)));
  good(await declare(moved, "struct pair { struct point a, b; };", null, USER));
});
