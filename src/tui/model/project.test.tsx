import { afterEach, expect, test } from "bun:test";
import { appendFile, cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openScreen } from "../testScreen.tsx";

let screen: Awaited<ReturnType<typeof openScreen>>;
afterEach(async () => { await screen.close(); });

const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/elf/project");
const title = (text: string) => text.split("\n")[0]!.slice(33).trim();
/** The file on the screen. */
const file = (text: string) => text.trimEnd().split("\n").at(-1)!.trim().split(" ")[0];
const isAt = (name: string, functionName: string) => (text: string) => file(text) === name && title(text).includes(`${functionName}(`);

const FILES = ["app", "libgreet.so.1", "libcount.so"];

test.each([
  { memory: "enough memory", maxMemory: Infinity, opened: FILES },
  // Only the file on the screen and the one before stay open.
  { memory: "no memory for two files", maxMemory: 0, opened: [...FILES, "libgreet.so.1", "app"] },
])("a call to an import opens its library, and escape goes back, with $memory", async ({ maxMemory, opened }) => {
  screen = await openScreen("project/app", undefined, null, { maxMemory });
  await screen.click("run");
  await screen.until(isAt("app", "run"));
  await screen.click("greet", "main");
  await screen.until(isAt("libgreet.so.1", "greet_new"));
  await screen.escape();
  await screen.until(isAt("app", "run"));
  await screen.click("count", "main");
  await screen.until(isAt("libcount.so", "count"));
  await screen.click("greet", "main"); // the import of a library, with its older version
  await screen.until(isAt("libgreet.so.1", "greet_old"));
  await screen.escape();
  await screen.escape();
  await screen.until(isAt("app", "run"));
  await screen.type("f");
  await screen.until(isAt("libcount.so", "count"));
  expect(screen.opened).toEqual([...opened]);
});

test("gander asks where a library is, and then goes to it", async () => {
  const folder = await mkdtemp(join(tmpdir(), "gander-project-"));
  await cp(join(FIXTURES, "app"), join(folder, "app"));
  const options = { dataFolder: join(folder, "data") };
  screen = await openScreen(join(folder, "app"), undefined, null, options);
  await screen.click("run");
  await screen.until(isAt("app", "run"));
  await screen.click("greet", "main");
  await screen.until("Folder or file of libgreet.so.1");
  await screen.enter();
  await screen.until("libgreet.so.1 is not there");
  await screen.typeAndEnter("/nothing");
  await screen.until("there is no file or folder");
  await screen.typeAndEnter(`${"\x7f".repeat(200)}${FIXTURES}`);
  await screen.until(isAt("libgreet.so.1", "greet_new"));

  // The next time it knows the place, and that the program is not the same file.
  await screen.close();
  await appendFile(join(folder, "app"), "new");
  screen = await openScreen(join(folder, "app"), undefined, null, options);
  await screen.until("app changed, so it does not have");
  await screen.click("run");
  await screen.until(isAt("app", "run"));
  await screen.click("greet", "main");
  await screen.until(isAt("libgreet.so.1", "greet_new"));
  await rm(folder, { recursive: true });
});

test("a click on a call of a crash in a library opens its file", async () => {
  const folder = await mkdtemp(join(tmpdir(), "gander-project-"));
  const log = join(folder, "log.txt");
  const frame = (index: number, place: string) => `    #${index} 0x7f000000${index}000  (/usr/lib/${place})`;
  await writeFile(log, ["==1==ERROR: AddressSanitizer: SEGV", frame(0, "libgreet.so.1+0x1414"), frame(1, "libcount.so+0x135a"), frame(2, "app+0x10014c6"), frame(3, "libother.so+0x10")].join("\n"));
  screen = await openScreen("project/app", { width: 160, height: 24 }, log);
  await screen.until(isAt("app", "run"));
  await screen.click("libgreet.so.1", "main");
  const text = await screen.until(isAt("libgreet.so.1", "greet_new"));
  expect(text).toContain("run+0x"); // the calls stay at the right
  await screen.click("libcount.so", "main");
  await screen.until(isAt("libcount.so", "count"));
  await screen.click("libother.so", "main");
  await screen.until("Folder or file of libother.so");
  await screen.escape();
  await screen.escape();
  await screen.until(isAt("libgreet.so.1", "greet_new"));
  await rm(folder, { recursive: true });
});
