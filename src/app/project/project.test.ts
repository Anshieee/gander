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
  expect((await gander("router", "libraries", "network.so")).out).toContain(join(temporary, "libraries/libc.so.6"));
  expect((await gander("", "libraries", "network.so")).out).toContain("notFound");

  await rm(join(temporary, "network.so"));
  expect((await gander("router", "info", "network.so")).error).toContain("and it is not there");
  expect(JSON.parse((await gander("router", "project", "--json")).out).answer).toMatchObject({ project: router, libraries: [join(temporary, "libraries")], files: [{ state: "same" }, { state: "same" }, { state: "notFound" }] });
  expect((await gander("router", "project", "remove", "network.so")).code).toBe(0);
  expect((await gander("router", "info", "network.so")).error).toContain("there is no file network.so");
  expect((await gander("router", "project", "delete")).error).toContain("there is no action delete");
  expect((await gander("router", "project", "--copy")).error).toContain("project has no option --copy");
});
