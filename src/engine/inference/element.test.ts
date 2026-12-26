import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { address } from "../../shared/index.ts";
import { type Image, loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { describeValues } from "./describeValues.ts";
import { elementText } from "./element.ts";
import { createNode } from "./node.ts";
import type { Step } from "./valueFlow.ts";

const decoder = await openDecoder();

async function openFixture(file: string, change: Partial<Image> = {}) {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf", file)).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const { image } = loaded;
  return { image, open: analyzeImage(decoder, { ...image, ...change }, await readDebugInfo(image, bytes), bytes) };
}

/** Built from indexed.c. What the operands of a function are, in the order of the code. */
async function readNotes(file: string, change: Partial<Image> = {}): Promise<(name: string) => string[]> {
  const { open, image } = await openFixture(file, change);
  return (name) => {
    const entry = open.functions.at(image.symbols.find((symbol) => symbol.name === name)!.address)!;
    if (entry.kind !== "code") throw new Error(`${name} has no code`);
    return [...describeValues(open, entry).meanings].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([, { operand }]) => (operand?.includes("[...]") ? operand : []));
  };
}

test.each([
  ["indexed", { letter: ["digits[...]"], number: ["numbers[...]"], count: ["items+0x8[...]"], part: ["record+0x8[...]"], place: ["&numbers[...]"] }],
  ["indexed.so", { letter: ["digits[...]"], number: ["numbers[...]"], count: ["items+0x8[...]"], part: ["record+0x8[...]"], place: ["&numbers[...]"] }],
  ["indexed-types", { letter: ["digits[...]"], number: ["numbers[...]"], count: ["items[...].count"], part: ["record.parts[...]"], place: ["&numbers[...]"] }],
])("an access with an index has the name of the variable: %s", async (file, expected) => {
  const notesOf = await readNotes(file);
  expect(Object.fromEntries(Object.keys(expected).map((name) => [name, notesOf(name)]))).toEqual(expected);
  expect(notesOf("given")).toEqual([]); // the function gets the address
});

test("an address before a table does not get the name of the variable before it", async () => {
  // `numbers[i - 1]`. In `indexed` the instruction only has an address inside `before`.
  expect((await readNotes("indexed"))("previous")).toEqual([]);
  expect((await readNotes("indexed.so"))("previous")).toEqual(["numbers-0x8[...]"]);
});

test("without symbols, the note has the address when only a register has it", async () => {
  const { symbols } = (loadImage(await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/indexed.so")).bytes()) as { image: Image }).image;
  const functions = symbols.filter(({ kind }) => kind === "function");
  expect((await readNotes("indexed.so", { symbols: functions }))("number")).toEqual(["0x3840[...]"]);
  expect((await readNotes("indexed", { symbols: functions }))("number")).toEqual([]);
});

test.each([
  ["far before the variable, in another one", "indexed.so", 0x3840n, -0x18n, "numbers-0x18[...]"],
  // In a file that can move, a plain number is never an address.
  ["a number that is no address", "indexed", 0x5n, 0n, null],
  ["a text", "indexed.so", 0x3e0n, 0n, '"0123456789abcdef"[...]'],
  ["the end of a text", "indexed.so", 0x3e0n + 9n, 0n, "0x3e9[...]"],
])("the register has %s", async (_, file, at, displacement, expected) => {
  const symbols = (await openFixture(file)).image.symbols.filter(({ name }) => name !== "digits");
  const { open } = await openFixture(file, { symbols });
  const base = createNode({ kind: "globalAddress", at: address(at) });
  const step = { instruction: { access: { base: 0, index: 7, scale: 1, displacement, width: 1 } }, base, index: createNode() } as unknown as Step;
  expect(elementText(open, { switches: [] } as never, step)).toBe(expected);
});

test("the table of a switch is not a variable", async () => {
  expect((await readNotes("switches.so"))("checked")).toEqual([]);
});
