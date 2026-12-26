import { afterEach, expect, test } from "bun:test";
import { copyFile, cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { addFiles, comment, countWaiting, makeProject, NO_OPTIONS, openFile, openProject, rename, updateFile } from "../../engine/index.ts";
import { address } from "../../shared/index.ts";
import { openScreen } from "../testScreen.tsx";

const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/elf");
const SIZE = { width: 180, height: 20 };

let screen: Awaited<ReturnType<typeof openScreen>>;
let temporary: string;
afterEach(async () => {
  await screen.close();
  await rm(temporary, { recursive: true });
});

const title = (text: string) => text.split("\n")[0]!.slice(33).trim();
/** The file on the screen. */
const file = (text: string) => text.trimEnd().split("\n").at(-1)!.trim().split(" ")[0];
const isAt = (name: string, functionName: string) => (text: string) => file(text) === name && title(text).includes(functionName);

const good = <T extends object>(result: T | { problem: string }): T => {
  if ("problem" in result) throw new Error(result.problem);
  return result as T;
};

/** A project with copies of some fixtures. */
async function start(...names: string[]) {
  temporary = await realpath(await mkdtemp(join(tmpdir(), "gander-own-")));
  const folder = join(temporary, "router");
  await mkdir(folder);
  const project = good(makeProject(folder, NO_OPTIONS));
  for (const name of names) await copyFile(join(FIXTURES, name), join(folder, basename(name)));
  good(await addFiles(project, names.map((name) => join(folder, basename(name))), NO_OPTIONS, false, { data: join(temporary, "data"), cache: "" }));
  return { folder, read: () => good(openProject(folder)) };
}

test("@ goes to another file of the project, and escape goes back", async () => {
  const { folder, read } = await start("values.so", "network.so", "cold.so");
  await rm(join(folder, "cold.so"));
  screen = await openScreen(join(folder, "values.so"), SIZE, null, { own: read() });
  await screen.until(isAt("values.so", "twice"));
  await screen.type("@");
  await screen.until((text) => text.includes("network.so") && /cold\.so +not there/.test(text));
  await screen.typeAndEnter("cold");
  await screen.until("cold.so: it is not there");
  await screen.typeAndEnter(`${"\x7f".repeat(4)}net`);
  await screen.until((text) => file(text) === "network.so" && text.includes("17 functions"));
  await screen.type("g");
  await screen.typeAndEnter(">go to a file");
  await screen.until("@");
  await screen.typeAndEnter("val");
  await screen.until(isAt("values.so", "twice"));
  await screen.escape();
  await screen.until((text) => file(text) === "network.so");
  await screen.escape();
  await screen.until(isAt("values.so", "twice"));
});

test("a adds the file on the screen with its edits, and then they can change", async () => {
  const { folder, read } = await start("network.so");
  const outside = join(temporary, "values.so");
  await copyFile(join(FIXTURES, "values.so"), outside);
  const dataFolder = join(temporary, "data");
  screen = await openScreen(outside, SIZE, null, { dataFolder });
  await screen.until(isAt("values.so", "twice"));
  await screen.type("@");
  await screen.until("There is no project here");
  await screen.type("n");
  await screen.until("Name of 0x15e0");
  await screen.typeAndEnter(`${"\x7f".repeat(20)}double_it`);
  await screen.until(isAt("values.so", "double_it"));
  await screen.close();

  screen = await openScreen(outside, SIZE, null, { dataFolder, own: read() });
  await screen.until((text) => text.includes("not in the project, a adds it") && title(text).includes("double_it"));
  await screen.type("a");
  await screen.until("values.so is in the project now, with its edit");
  await screen.until((text) => isAt("values.so", "double_it")(text) && !text.includes("a adds it"));
  await screen.type("n");
  await screen.until("Name of 0x15e0");
  await screen.typeAndEnter(`${"\x7f".repeat(20)}in_project`);
  await screen.until(isAt("values.so", "in_project"));
  expect(read().files.map(({ path }) => path)).toEqual([join(folder, "network.so"), outside]);
  await screen.type("a");
  await screen.until("is in the project already");
});

/** A project where a new build took the place of a file with three edits, and only the place of one is sure. */
async function startRebuilt() {
  const { folder, read } = await start("rebuilt-old.so");
  const path = join(folder, "rebuilt-old.so");
  const folders = { data: join(temporary, "data"), cache: join(temporary, "cache") };
  const { image } = good(await openFile(path, folders, read()));
  for (const _ of image.functions.discover());
  const user = { by: "user", reason: null } as const;
  good(rename(image, address(0x1110n), "checksum", user));
  good(rename(image, address(0x12c0n), "close_new", user));
  good(comment(image, address(0x12c0n), "about it", user));
  await copyFile(join(FIXTURES, "rebuilt-new.so"), path);
  return { path, folders, read };
}

test("a file that changed says so, and a moves the edits to the new version", async () => {
  const { path, read } = await startRebuilt();
  screen = await openScreen(path, SIZE, null, { own: read() });
  await screen.until("rebuilt-old.so changed after it was added");
  await screen.until("changed after it was added, a takes the new version");
  await screen.type("a");
  await screen.until((text) => text.includes("rebuilt-old.so: 1 edit moved, 2 without a sure place") && text.includes("checksum") && !text.includes("a takes the new version"));
  expect(read().files[0]!.earlier).toHaveLength(1);

  await screen.until((text) => /name close_new: its code changed +sub_1310/.test(text) && text.includes("comment about it"));
  await screen.typeAndEnter("close"); // the list is open already
  await screen.until((text) => title(text).includes("sub_1310") && text.includes("If this is close_new, give it the name with n"));
  await screen.type("n");
  await screen.until("Name of 0x1310");
  await screen.typeAndEnter(`${"\x7f".repeat(20)}close_new`);
  await screen.until((text) => title(text).includes("close_new"));
  await screen.type("a");
  await screen.until((text) => text.includes("rebuilt-old.so: 1 edit moved") && text.includes("about it"));
  await screen.type("a");
  await screen.until("is in the project already");
  await screen.type("?");
  await screen.until("No edit needs a place here");
});

test("a file says when it opens that some edits still wait for a place", async () => {
  const { path, folders, read } = await startRebuilt();
  const project = read();
  good(await updateFile(project, project.files[0]!, path, folders));
  screen = await openScreen(path, SIZE, null, { own: read() });
  await screen.until("2 edits of earlier versions are not here. a looks for their place");
  await screen.type("g"); // another key takes the message away
  await screen.escape();
  await screen.until((text) => !text.includes("are not here"));
  await screen.type("?");
  await screen.until("2 edits of earlier versions are not here");
  await screen.type("a");
  await screen.until((text) => text.includes("0 edits moved, 2 without a sure place") && text.includes("name close_new: its code changed") && text.includes("^X discards the edit"));
  await screen.control("x");
  await screen.until((text) => text.includes("Discarded. To take it back: gander project restore rebuilt-old.so") && !text.includes("name close_new:") && text.includes("comment about it:"));
  await screen.control("x"); // the last one closes the list
  await screen.until((text) => !text.includes("comment about it:"));
  await screen.type("?");
  await screen.until("No edit needs a place here");
  expect(read().files.map((file) => countWaiting(read(), file))).toEqual([0]);
});

test("a file that a added is a library of the others", async () => {
  const { folder, read } = await start("values.so");
  const app = join(folder, "app");
  await copyFile(join(FIXTURES, "project/app"), app);
  await addFiles(read(), [app], NO_OPTIONS, false, { data: join(temporary, "data"), cache: join(temporary, "cache") });
  await cp(join(FIXTURES, "project"), join(temporary, "beside"), { recursive: true });
  screen = await openScreen(join(temporary, "beside/libgreet.so.1"), SIZE, null, { own: read() });
  await screen.until("a adds it");
  await screen.type("a");
  await screen.until("libgreet.so.1 is in the project now");
  await screen.type("@");
  await screen.until("app");
  await screen.typeAndEnter("app");
  await screen.click("run");
  await screen.until(isAt("app", "run"));
  await screen.click("greet", "main");
  await screen.until(isAt("libgreet.so.1", "greet_new"));
});

test("u shows the uses in all the files of the project, and goes to them", async () => {
  const { folder, read } = await start("project/app", "project/libgreet.so.1", "project/libcount.so");
  screen = await openScreen(join(folder, "libgreet.so.1"), SIZE, null, { own: read() });
  await screen.click("greet_new");
  await screen.until(isAt("libgreet.so.1", "greet_new"));
  await screen.type("u");
  // libcount.so uses the other version of the function, with the same name.
  await screen.until((text) => / 1 use in the project of greet_new *$/m.test(text) && /1 +call run\+0xf/.test(text) && !text.includes("libcount.so"));
  await screen.type("]");
  await screen.until(isAt("app", "run"));
  await screen.click("greet  ", "main"); // an import is the thing that it goes to
  await screen.until(isAt("libgreet.so.1", "greet_new"));
  await screen.type("l");
  await screen.until((text) => !text.includes("in the project of"));
  await screen.escape();
  await screen.until(isAt("app", "run"));
  await screen.click("_start");
  await screen.until(isAt("app", "_start"));
  await screen.type("u");
  await screen.until("No file of the project uses _start");
});

test("the open list of uses has the new names of all the files", async () => {
  const { folder, read } = await start("project/app", "project/libgreet.so.1");
  screen = await openScreen(join(folder, "libgreet.so.1"), SIZE, null, { own: read() });
  await screen.click("greet_new");
  await screen.until(isAt("libgreet.so.1", "greet_new"));
  await screen.type("u");
  await screen.until((text) => / 1 use in the project of greet_new *$/m.test(text));
  await screen.type("n");
  await screen.typeAndEnter(`${"\x7f".repeat(9)}hello`);
  await screen.until((text) => / 1 use in the project of hello *$/m.test(text));
  await screen.type("]");
  await screen.until(isAt("app", "run"));
  await screen.click("push     rbp", "main"); // the selected row is a call, and its function has a name of its own
  await screen.type("n");
  await screen.until("Name of 0x10014b0");
  await screen.typeAndEnter(`${"\x7f".repeat(3)}start_all`);
  await screen.until((text) => /1 +call start_all\+0xf/.test(text));
});

test("a library that the user finds stays in the project", async () => {
  const { folder, read } = await start("values.so");
  await copyFile(join(FIXTURES, "project/app"), join(folder, "app"));
  await cp(join(FIXTURES, "project"), join(temporary, "libraries"), { recursive: true });
  screen = await openScreen(join(folder, "app"), SIZE, null, { own: read() });
  await screen.click("run");
  await screen.until(isAt("app", "run"));
  await screen.click("greet", "main");
  await screen.until("Folder or file of libgreet.so.1");
  await screen.enter(); // it is not in that folder, so the project does not remember it
  await screen.until("libgreet.so.1 is not there");
  await screen.typeAndEnter(`${"\x7f".repeat(200)}${join(temporary, "libraries")}`);
  await screen.until(isAt("libgreet.so.1", "greet_new"));
  await screen.until(() => read().libraries.length > 0);
  expect(read().libraries).toEqual([join(temporary, "libraries")]);
});
