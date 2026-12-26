import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { type Image, loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { calledText } from "./called.ts";
import { followValues } from "./followValues.ts";

const decoder = await openDecoder();

/** Built from called.c. */
async function openFixture(file: string, change: (image: Image) => Partial<Image> = () => ({})) {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf", file)).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const { image } = loaded;
  return { image, open: analyzeImage(decoder, { ...image, ...change(image) }, await readDebugInfo(image, bytes), bytes) };
}

/** What the calls of a function that have no address reach, in the order of the code. */
async function readCalled(file: string, change?: (image: Image) => Partial<Image>): Promise<(name: string) => string[]> {
  const { image, open } = await openFixture(file, change);
  return (name) => {
    const entry = open.functions.at(image.symbols.find((symbol) => symbol.name === name)!.address)!;
    if (entry.kind !== "code") throw new Error(`${name} has no code`);
    const { called } = followValues(open, entry);
    return entry.calls.flatMap(({ from, to }) => (to.kind !== "computed" ? [] : called.has(from) ? calledText(open, called.get(from)!).replace(/ in 0x[0-9a-f]+/, "") : "?"));
  };
}

test("a table says which functions its calls reach", async () => {
  for (const file of ["called", "called.so"]) {
    const calledIn = await readCalled(file);
    expect(calledIn("table")).toEqual(["one of 3: add, take, twice"]);
    expect(calledIn("run")).toEqual(["one of 3: half, add, take"]); // `commands[i].run`, 8 bytes after the start
    expect(calledIn("find")).toEqual(["one of 3: half, add, take"]); // a pointer that goes from one to the next
    expect(calledIn("changing")).toEqual(["one of 2 at first: take, half"]);
    expect(calledIn("given")).toEqual(["?"]);
  }
  expect((await readCalled("called"))("back")).toEqual(["one of 3: add, take, twice"]);
});

test("without the size of the table, it ends at what is no function", async () => {
  const names = new Set(["steps", "commands", "other_steps"]);
  const calledIn = await readCalled("called", ({ symbols }) => ({ symbols: symbols.filter(({ name }) => !names.has(name)) }));
  expect(calledIn("table")).toEqual(["one of 3 or more: add, take, twice"]);
  expect(calledIn("run")).toEqual(["one of 3 or more: half, add, take"]);
});

test("a register can keep the address of an import, or of one of two functions", async () => {
  expect((await readCalled("called.so"))("same")).toEqual(["strcmp", "strcmp", "strcmp", "strcmp"]);
  expect((await readCalled("called"))("choose")).toEqual(["twice or half", "twice or half"]);
});

test("the code goes on after a call through a variable that starts with `abort`", async () => {
  const { image, open } = await openFixture("called.so");
  const entry = open.functions.at(image.symbols.find(({ name }) => name === "goes_on")!.address)!;
  const [call] = entry.kind === "code" ? entry.calls : [];
  expect(call!.to.kind).toBe("computed");
  expect(open.functions.endsAt(entry.address, call!)).toBe(false);
  expect(open.functions.importInSlot(open.code.block(open.code.positionOf(call!.from)!)[0]!.memory!)?.name).toBe("abort"); // the data still shows it
});

test("a pointer that the program can change only has its function at first", async () => {
  for (const file of ["called", "called.so"]) {
    const calledIn = await readCalled(file);
    expect(calledIn("changes")).toEqual(["add at first"]);
    expect(calledIn("imported")).toEqual(["strcmp at first"]);
    expect(calledIn("changes_twice")).toEqual(["add at first", "add at first"]);
  }
  // Without symbols, it is still not a place that only the linker writes.
  const calledIn = await readCalled("called.so", ({ symbols }) => ({ symbols: symbols.filter(({ name }) => name !== "hook") }));
  expect(calledIn("changes_twice")).toEqual(["add at first", "add at first"]);
});

test("a place of the stack that something else can write does not keep its function", async () => {
  for (const file of ["called", "called.so"]) {
    const calledIn = await readCalled(file);
    for (const name of ["by_address", "in_memory", "by_index"]) expect(calledIn(name).filter((text) => text !== "?")).toEqual([]);
  }
});

test("a number that goes with the index moves the start of the table", async () => {
  expect((await readCalled("called.so"))("column")).toEqual(["one of 3: take, twice, half"]);
  for (const file of ["called", "called.so"]) expect((await readCalled(file))("middle")).toEqual(["one of 3: add, take, twice"]);
});

test("a variable with a function that the system chooses can change", async () => {
  expect((await readCalled("called.so"))("changes_picked")).toEqual(["pick at first"]);
});

test("an address before a table does not start another one", async () => {
  for (const file of ["called", "called.so"]) expect((await readCalled(file))("before")).toEqual(["one of 3: add, take, twice"]);
});
