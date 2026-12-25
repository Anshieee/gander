import { afterAll, expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";

const temporary = await realpath(await mkdtemp(join(tmpdir(), "gander-app-")));
afterAll(() => rm(temporary, { recursive: true }));
const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/elf");

/** `folder`: where the command starts, inside the one for the tests. */
async function gander(folder: string, ...args: string[]) {
  const run = Bun.spawn([process.execPath, join(import.meta.dir, "../main.ts"), ...args], {
    cwd: join(temporary, folder), env: { ...process.env, XDG_CACHE_HOME: join(temporary, "cache"), XDG_DATA_HOME: join(temporary, "data") }, stdout: "pipe", stderr: "pipe",
  });
  const [out, error, code] = await Promise.all([text(run.stdout), text(run.stderr), run.exited]);
  return { out, error, code };
}

test("inside a project, a command knows the files and the options", async () => {
  await mkdir(join(temporary, "router/a"), { recursive: true });
  await mkdir(join(temporary, "router/b"));
  await mkdir(join(temporary, "libraries"));
  for (const to of ["router/a/tool.so", "router/b/tool.so", "network.so", "libraries/libc.so.6"]) await copyFile(join(FIXTURES, "network.so"), join(temporary, to));
  const router = join(temporary, "router");

  expect((await gander("router", "project")).error).toContain("gander project new");
  expect((await gander("", "project", "new", "router", "--libraries", "nothing")).error).toBe("there is no file or folder nothing\n");
  expect((await gander("", "project", "new", "router", "--libraries", "libraries")).code).toBe(0);
  expect((await gander("", "project", "new", "router")).error).toContain("is a project already");
  expect((await gander("router", "project", "add")).error).toContain("write a file or an option");
  await gander("router", "project", "add", "a/tool.so", "b/tool.so", "../network.so");

  expect((await gander("router", "info", "tool.so")).error).toBe("2 files of the project have the name tool.so. Write more of the path: a/tool.so, b/tool.so\n");
  expect(await gander("router/b", "info", "tool.so")).toMatchObject({ code: 0, error: `project: ${router}\n` }); // the one of the current folder
  const renamed = JSON.parse((await gander("router/a", "rename", "network.so", "dial", "call_home", "--json")).out);
  expect(renamed).toMatchObject({ answer: [{ value: "call_home" }], project: router });
  expect(JSON.parse((await gander("", "edits", "network.so", "--json")).out)).toMatchObject({ answer: [], project: null });
  expect(JSON.parse((await gander("", "edits", "network.so", "--json", "--project", "router")).out).answer).toHaveLength(1);
  expect((await gander("router", "libraries", "network.so")).out).toContain("../libraries/libc.so.6");
  expect((await gander("", "libraries", "network.so")).out).toContain("notFound");

  await rm(join(temporary, "network.so"));
  expect((await gander("router", "info", "network.so")).error).toContain(`../network.so of the project ${router}: it is not there`);
  expect(JSON.parse((await gander("router", "project", "--json")).out)).toMatchObject({ project: router, answer: { libraries: ["../libraries"], files: [{ state: "same" }, { state: "same" }, { file: "../network.so", state: "notFound" }] } });
  expect((await gander("router", "project", "remove", "network.so")).code).toBe(0);
  expect((await gander("router", "info", "network.so")).error).toContain("there is no file network.so");
  expect((await gander("router", "project", "remove")).error).toContain("project remove needs more: gander project remove <file>");
  expect((await gander("router", "project", "new", "a", "b")).error).toContain("b is too much for project new: gander project new [folder]");
  expect((await gander("router", "project", "delete")).error).toContain("there is no action delete");
  expect((await gander("router", "project", "--copy")).error).toContain("project has no option --copy");
});

test("update moves the edits to the new version, and says what to do with the others", async () => {
  await mkdir(join(temporary, "rebuilt"));
  const tool = join(temporary, "rebuilt/tool.so");
  await copyFile(join(FIXTURES, "rebuilt-old.so"), tool);
  await gander("rebuilt", "project", "new");
  await gander("rebuilt", "project", "add", "tool.so");
  await gander("rebuilt", "rename", "tool.so", "0x1110", "checksum");
  await gander("rebuilt", "rename", "tool.so", "0x12c0", "close_new");
  await gander("rebuilt", "comment", "tool.so", "0x12c0", "about it");
  await copyFile(join(FIXTURES, "rebuilt-new.so"), tool);
  expect((await gander("rebuilt", "rename", "tool.so", "0x1160", "checksum")).error).toContain("gander project update 'tool.so'");
  expect((await gander("rebuilt", "project")).out).toContain("tool.so  3 edits. It changed after it was added: gander project update");
  expect(JSON.parse((await gander("rebuilt", "project", "add", "tool.so", "--json")).out).answer).toMatchObject([{ file: "tool.so", result: expect.stringContaining("new version. gander project update"), edits: 0, waiting: 3 }]);
  const { out, code } = await gander("rebuilt", "project", "update");
  expect(code).toBe(0);
  expect(out).toContain('tool.so  1 edit moved, 2 without a sure place\n');
  expect(out).toContain('tool.so  name "close_new" (edit 2), which was at 0x12c0: its code changed. Look at sub_1310\n');
  expect(out).toContain('tool.so  comment "about it" (edit 3), which was at 0x12c0 close_new: its code changed. Look at sub_1310\n');
  expect(JSON.parse((await gander("rebuilt", "project", "update", "tool.so", "--json")).out).answer).toMatchObject({ files: [{ file: "tool.so", moved: 0, left: 2 }], left: [{ edit: 2, kind: "name", candidates: [{ address: "0x1310", where: "sub_1310" }] }, { kind: "comment" }] });
  expect((await gander("rebuilt", "project", "update", "nothing")).error).toContain("there is no nothing in the project");
  expect((await gander("rebuilt", "project")).out).toContain("tool.so  1 edit. 2 edits of earlier versions: gander project update");
  expect((await gander("rebuilt", "project", "discard", "close_new")).error).toContain("close_new is not the number of an edit. gander project update shows");
  expect((await gander("rebuilt", "project", "discard", "1")).error).toContain("no edit with the number 1 waits for a place. gander project update shows");
  expect(JSON.parse((await gander("rebuilt", "project", "discard", "2", "3", "--json")).out).answer).toMatchObject([{ file: "tool.so", edit: 2, value: "close_new", result: "discarded" }, { edit: 3 }]);
  expect((await gander("rebuilt", "project")).out).toContain("tool.so  1 edit. 2 discarded: gander project restore takes them back\n");
  expect(JSON.parse((await gander("rebuilt", "project", "restore", "tool.so", "--json")).out).answer).toEqual([{ file: "tool.so", restored: 2 }]);
  await rm(tool);
  expect((await gander("rebuilt", "project", "update", "tool.so")).error).toContain("tool.so: it is not there. When it is at another path");
});

test("with a folder, a command is about all the files of the project there", async () => {
  await mkdir(join(temporary, "many/lib"), { recursive: true });
  for (const [from, to] of [["project/app", "app"], ["project/libgreet.so.1", "lib/libgreet.so.1"], ["project/libcount.so", "lib/libcount.so"]] as const) await copyFile(join(FIXTURES, from), join(temporary, "many", to));
  expect((await gander("many", "strings", ".")).error).toContain("it is a folder that is not in a project");
  await gander("many", "project", "new");
  await gander("many", "project", "add", "app", "lib/libgreet.so.1", "lib/libcount.so");
  const ask = async (...args: string[]) => JSON.parse((await gander("many", ...args, "--json")).out);

  // The files of the project are the libraries of each other. Each import goes to its version of the function.
  expect((await ask("uses", ".", "greet")).answer).toMatchObject([
    { file: "app", address: "0x10014bf", how: "call", where: "run+0xf", of: { status: "linked", file: "lib/libgreet.so.1", address: "0x1410" } },
    { file: "lib/libcount.so", address: "0x1359", how: "call", where: "count+0x9", of: { status: "linked", file: "lib/libgreet.so.1", address: "0x1400" } },
  ]);
  await gander("many", "rename", "libgreet.so.1", "0x1410", "say_hello");
  expect((await ask("uses", ".", "say_hello")).answer).toMatchObject([{ file: "app", where: "run+0xf" }]);
  expect((await ask("uses", "lib", "say_hello")).answer).toEqual([]);
  expect((await ask("uses", ".", "missing")).answer).toMatchObject([{ file: "app", of: { status: "libraryNotFound" } }]);
  expect((await gander("many", "uses", ".", "nothing")).error).toContain("no file has nothing");
  expect((await gander("many", "uses", ".", "0x1410")).error).toContain("each file has its own ones");

  const all = await ask("functions", ".");
  expect(all.more).toBe(0);
  expect(await ask("functions", ".", "--skip", "4", "--limit", "3")).toMatchObject({ answer: all.answer.slice(4, 7), more: all.answer.length - 7 });
  expect(new Set(all.answer.map(({ file }: { file: string }) => file))).toEqual(new Set(["app", "lib/libgreet.so.1", "lib/libcount.so"]));
  expect((await ask("info", "lib")).answer).toMatchObject([{ file: "lib/libgreet.so.1", type: "shared" }, { file: "lib/libcount.so" }]);
  await rm(join(temporary, "many/lib/libcount.so"));
  expect(await ask("search", ".", "count")).toMatchObject({ answer: [{ file: "app", name: "count" }], diagnostics: [{ part: "lib/libcount.so", problem: expect.stringContaining("it is not there") }] });

  expect((await gander("many", "marks", ".", "wrong")).error).toContain("app: wrong is not a mark");
  expect((await gander("many", "rename", ".", "greet", "other")).error).toContain("this command is about one file");
  expect((await gander("", "strings", "many/lib", "--project", "router")).error).toContain("has no files there");
});

test("a file next to the project has a short path, which is also its name", async () => {
  await mkdir(join(temporary, "beside/rootfs/bin"), { recursive: true });
  await copyFile(join(FIXTURES, "values.so"), join(temporary, "beside/rootfs/bin/tool"));
  await gander("beside", "project", "new", "project");
  await gander("beside", "project", "add", "rootfs/bin/tool", "--project", "project");
  expect(JSON.parse((await gander("beside/project", "info", ".", "--json")).out).answer).toMatchObject([{ file: "../rootfs/bin/tool" }]);
  expect((await gander("beside", "info", "../rootfs/bin/tool", "--project", "project")).code).toBe(0); // from another folder
  expect(await Bun.file(join(temporary, "beside/project/gander.json")).text()).toContain(join(temporary, "beside/rootfs/bin/tool")); // the project can move, and the file does not
});
