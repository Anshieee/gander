import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";

const folder = await mkdtemp(join(tmpdir(), "gander-learn-"));
afterAll(() => rm(folder, { recursive: true }));
const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/library");
const PROGRAM = join(FIXTURES, "program");
const LIBRARY = join(FIXTURES, "libitems.a");

async function gander(...args: string[]) {
  const run = Bun.spawn([process.execPath, join(import.meta.dir, "../main.ts"), ...args], { env: { ...process.env, XDG_CACHE_HOME: folder, XDG_DATA_HOME: folder }, stdout: "pipe", stderr: "pipe" });
  const [out, error] = await Promise.all([text(run.stdout), text(run.stderr), run.exited]);
  return { out, error, answer: () => JSON.parse(out).answer };
}

test("gander names the functions of a library that it learned, until the user takes it away", async () => {
  expect((await gander("learn")).out).toContain("(nothing. gander learn libfoo.a");
  expect((await gander("learn", LIBRARY, "--json")).answer()).toEqual([{ library: "items", functions: 11, result: "learned" }]);
  expect((await gander("learn", "--json")).answer()).toEqual([{ library: "items", functions: 11 }]);
  const [inside, own, add] = await Promise.all([gander("inside", PROGRAM, "--json"), gander("functions", PROGRAM, "--own", "--json"), gander("function", PROGRAM, "add_item")]);
  expect(inside.answer()).toMatchObject([{ library: "items", version: null, functions: 9 }]);
  expect(own.answer().map(({ name }: { name: string }) => name)).toEqual(["sub_1001460", "sub_1001480", "sub_1001490", "sub_10018b0"]);
  expect(add.out).toMatch(/^library +items, which has the same code$/m);
  expect((await gander("learn", "items", "--remove")).out).toContain("removed");
  expect((await gander("learn", LIBRARY, "--remove")).out).toContain("gander did not learn it");
  expect((await gander("inside", PROGRAM)).out).toContain("(nothing. ");
});

test("a new version takes the place of the one before, and a file without code does not stop the others", async () => {
  const empty = join(folder, "libdl.a");
  await Bun.write(empty, "!<arch>\n");
  expect((await gander("learn", empty, join(FIXTURES, "libolder.a"), LIBRARY, "--json")).answer()).toMatchObject([{ library: "dl", functions: null }, { library: "older", result: "learned" }, { library: "items" }]);
  await gander("learn", LIBRARY, "--name", "older");
  expect((await gander("learn", "--json")).answer()).toEqual([{ library: "items", functions: 11 }, { library: "older", functions: 11 }]);
  await gander("learn", "items", "older", "--remove");
});

test("a file that is not an archive says what to give", async () => {
  expect((await gander("learn", PROGRAM)).error).toContain("it is not an archive such as libfoo.a");
  expect((await gander("learn", "nothing.a")).error).toContain("there is no file nothing.a");
  expect((await gander("learn", "--at", "main")).error).toContain("learn has no option --at");
});
