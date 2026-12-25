import { afterEach, expect, test } from "bun:test";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openScreen } from "../testScreen.tsx";

let screen: Awaited<ReturnType<typeof openScreen>>;
afterEach(async () => { await screen.close(); });

const LOG = join(import.meta.dir, "../../../tests/fixtures/crash.txt");
const SIZE = { width: 160, height: 24 };
/** The title of the centre. The functions are at its left only when there is room. */
const title = (text: string) => text.split("\n")[0]!.slice(33).trim();

test("a crash log goes to the instruction that failed, and ] goes to the callers", async () => {
  screen = await openScreen("crash", SIZE, LOG);
  const text = await screen.until((text) => title(text).startsWith("void put(") && text.includes("Invalid write of size 1"));
  expect(text).toContain("put+0x6");
  await screen.type("]");
  await screen.until((text) => title(text).startsWith("void reuse("));
  await screen.type("]");
  await screen.until((text) => title(text).startsWith("int main("));
  await screen.type("]"); // the next one is in the file of Valgrind, and it is left out
  await screen.until((text) => title(text).startsWith("void reuse("));
  await screen.type("[[[[");
  await screen.until((text) => title(text).startsWith("void put("));

  await screen.type("n");
  await screen.typeAndEnter(`${"\x7f".repeat(10)}write_it`);
  await screen.until("write_it+0x6");
  await screen.type("l");
  await screen.until((text) => !text.includes("Invalid write"));
});

test("a log that cannot be used says why, and the user can write another one", async () => {
  screen = await openScreen("hello", SIZE);
  await screen.until("7 functions");
  await screen.type("l");
  await screen.typeAndEnter(LOG);
  await screen.until("no call of the log is in hello");
  await screen.typeAndEnter("x");
  await screen.until("no such file");
  await screen.escape();
  await screen.until((text) => !text.includes("Crash log or core dump to open"));
});

test("the list follows the call when the stack is long", async () => {
  const folder = await mkdtemp(join(tmpdir(), "gander-crash-"));
  const log = join(folder, "long.txt");
  await writeFile(log, Array.from({ length: 40 }, (_, i) => `#${i} 0x${i % 2 ? "555555555300 main" : "555555555210 put"} (crash + 0x${i % 2 ? "1300" : "1210"})`).join("\n"));
  screen = await openScreen("crash", SIZE, log);
  await screen.until((text) => title(text).startsWith("void put(") && !text.includes("39  main"));
  await screen.type("]".repeat(39));
  await screen.until((text) => text.includes("39  main+0x3c"));
  await rm(folder, { recursive: true });
});

test("i shows how data from outside gets to the function, and a click goes to a call", async () => {
  screen = await openScreen("records", SIZE);
  await screen.until("16 functions");
  await screen.click("sub_1001a60");
  await screen.until((text) => title(text).startsWith("sub_1001a60"));
  await screen.type("i");
  const text = await screen.until("From outside to sub_1001a60");
  expect(text).toContain("fread, called from main");
  expect(text).toContain("sub_1001820+0x14 (takes the address)");
  await screen.type("n");
  await screen.typeAndEnter("print_all"); // it had no name
  await screen.until("From outside to print_all");
  await screen.type("]");
  await screen.until((text) => title(text).startsWith("main"));
  await screen.type("]]"); // fread is in another file
  await screen.until((text) => title(text).startsWith("sub_1001940"));
  await screen.type("l");
  await screen.until((text) => !text.includes("From outside"));
});

const CORE = join(import.meta.dir, "../../../tests/fixtures/core");

/** A folder with a program and its core dump, and without its libraries. */
async function unpack(name: string) {
  const folder = await mkdtemp(join(tmpdir(), "gander-core-"));
  await writeFile(join(folder, "core"), Bun.gunzipSync(await Bun.file(join(CORE, `${name}.core.gz`)).bytes()));
  await cp(join(CORE, name), join(folder, name));
  return { folder, program: join(folder, name), core: join(folder, "core") };
}

test("a core dump shows more calls when the user says where a library is", async () => {
  const { folder, program, core } = await unpack("program");
  screen = await openScreen(program, { width: 160, height: 40 }, core);
  const text = await screen.until("need the file");
  expect(text).toContain("Core dump");
  expect(text).not.toContain("walk+");
  await screen.click(/(?<!file )libwalk\.so /, "main");
  await screen.until("Folder or file of libwalk.so");
  await screen.typeAndEnter(`${"\x7f".repeat(200)}${CORE}`);
  await screen.until((text) => title(text).startsWith("restore") && text.includes("sub_1040+0xc"));
  expect(await screen.text()).not.toContain("need the file");
  await rm(folder, { recursive: true });
});

test("a core dump has threads, memory and callers, and new names", async () => {
  const { folder, program, core } = await unpack("threads");
  screen = await openScreen(program, { width: 160, height: 60 }, core);
  await screen.until((text) => title(text).startsWith("crash") && text.includes("SIGSEGV at 0x10"));
  await screen.type("]");
  await screen.until((text) => title(text).startsWith("main"));
  await screen.type("s");
  await screen.until("A core dump cannot run");
  await screen.type("[");
  await screen.until((text) => title(text).startsWith("crash"));

  await screen.alt("m");
  await screen.until("[stack of thread");
  await screen.escape();
  await screen.type("n");
  await screen.typeAndEnter(`${"\x7f".repeat(10)}write_it`);
  await screen.until("write_it+0xe");

  await screen.click("thread 26165", "main");
  await screen.until("another thread crashed");
  await screen.type("l");
  await screen.until((text) => !text.includes("Core dump"));
  await rm(folder, { recursive: true });
});

test("a core dump of a library shows the first call in the library", async () => {
  const { folder, core } = await unpack("program");
  screen = await openScreen(join(CORE, "libwalk.so"), SIZE, core);
  await screen.until((text) => title(text).startsWith("restore") && text.includes("SIGSEGV at 0x20"));
  await rm(folder, { recursive: true });
});

test("a variable has its value of the core dump, and the one of the file after it closes", async () => {
  const { folder, program, core } = await unpack("values");
  screen = await openScreen(program, SIZE, core);
  await screen.until((text) => title(text).startsWith("void crash"));
  await screen.type("g");
  await screen.typeAndEnter("name");
  await screen.until((text) => title(text).includes("char name[32]  in memory now") && text.includes('"written while it ran"'));
  await screen.type("g");
  await screen.typeAndEnter("first");
  const line = (await screen.until(".next = 0x")).split("\n").find((text) => text.includes(".next = "))!;
  const next = /0x\w+/.exec(line)![0];
  await screen.click(next, "main");
  await screen.until((text) => text.includes("Memory  ") && text.includes(`${next.slice(2)}  2a 00 00 00`)); // its id is 42
  await screen.type("l");
  await screen.until((text) => title(text).includes("item first") && !title(text).includes("in memory") && /\.next = 0\s/.test(text));
  await rm(folder, { recursive: true });
});

test("a core dump shows the variables of the selected call, and a click opens one", async () => {
  const { folder, program, core } = await unpack("locals-o0");
  screen = await openScreen(program, { width: 160, height: 48 }, core);
  expect(await screen.until("where = 0x10")).toContain("number = 117");
  await screen.type("]");
  await screen.type("]");
  await screen.until("\u25b8 pair = { .first = 1, .second = 3.5 }");
  await screen.click("pair = ", "main");
  await screen.until((text) => text.includes("\u25be pair =") && / {4}\.second = 3\.5/.test(text));
  await screen.click("ratio = ", "main");
  await screen.until("7ffe3e456f10 "); // the memory where it is
  await screen.click("pair = ", "main");
  await screen.until("\u25b8 pair = { .first = 1");
  await rm(folder, { recursive: true });
});
