import { afterAll, expect, test } from "bun:test";
import { copyFile, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { address, hex } from "../../shared/index.ts";
import { addFiles } from "./addFiles.ts";
import { makeProject, NO_OPTIONS, openProject, type Project } from "./project.ts";
import { findLocationUses } from "./projectUses.ts";

const temporary = await realpath(await mkdtemp(join(tmpdir(), "gander-")));
afterAll(() => rm(temporary, { recursive: true }));
const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/elf/project");
const folders = { data: join(temporary, "data"), cache: join(temporary, "cache") };

const good = <T extends object>(result: T | { problem: string }): T => {
  if ("problem" in result) throw new Error(result.problem);
  return result as T;
};

async function start(name: string, files: readonly string[]): Promise<Project> {
  const folder = join(temporary, name);
  const project = good(makeProject(folder, NO_OPTIONS));
  for (const file of files) await copyFile(join(FIXTURES, file), join(folder, file));
  good(await addFiles(project, files.map((file) => join(folder, file)), NO_OPTIONS, false, folders));
  return good(openProject(folder));
}

/** The files with a use, with its address and how sure the link is. */
async function usesOf(project: Project, file: string, at: string) {
  const found: string[] = [];
  const diagnostics = await findLocationUses(project, { path: join(project.folder, file), address: address(BigInt(at)) }, folders, ({ path, target, uses }) => {
    for (const { from } of uses) found.push(`${basename(path)} ${hex(from)} ${target.kind}`);
  });
  return { found, diagnostics };
}

test("each version of a function has its own uses, and an import has those of what it goes to", async () => {
  const project = await start("versions", ["app", "libgreet.so.1", "libcount.so"]);
  expect(await usesOf(project, "libgreet.so.1", "0x1410")).toEqual({ found: ["app 0x10014bf linked"], diagnostics: [] });
  expect((await usesOf(project, "libgreet.so.1", "0x1400")).found).toEqual(["libcount.so 0x1359 linked"]);
  for (const [file, at] of [["libcount.so", "0x1350"], ["app", "0x1001530"]] as const) expect((await usesOf(project, file, at)).found).toEqual(["app 0x10014c6 linked"]); // count
});

test("a use whose library is not known is there too, and says so", async () => {
  const project = await start("unknown", ["app", "libgreet.so.1"]);
  expect((await usesOf(project, "app", "0x1001530")).found).toEqual(["app 0x10014c6 libraryNotFound"]); // count, of libcount.so
  const names = ["one/libcount.so", "two/libcount.so"].map((name) => join(project.folder, name));
  const bytes = await Bun.file(join(FIXTURES, "libcount.so")).bytes();
  await Bun.write(names[0]!, bytes);
  await Bun.write(names[1]!, [bytes, "another file"]);
  const both = good(await addFiles(project, names, NO_OPTIONS, false, folders)).project;
  expect((await usesOf(both, "one/libcount.so", "0x1350")).found).toEqual(["app 0x10014c6 ambiguous"]);
  await rm(join(project.folder, "app"));
  expect((await usesOf(both, "libgreet.so.1", "0x1410")).diagnostics).toContainEqual({ part: join(project.folder, "app"), problem: expect.stringContaining("it is not there") });
});
