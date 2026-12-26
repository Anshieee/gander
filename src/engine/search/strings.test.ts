import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { type Image, loadImage, readDebugInfo } from "../../loaders/index.ts";
import { address, fileOffset } from "../../shared/index.ts";
import { Memory } from "../memory.ts";
import { analyzeImage, type OpenImage } from "../openImage.ts";
import { findUses } from "../uses/findUses.ts";
import { findStrings, usesOfString } from "./strings.ts";

const START = 0x1000n;

/** `used`: the places of the data that the code uses. `pointers`: where the system writes an address. */
function openData(data: string | Uint8Array, used: readonly number[], pointers: readonly number[] = []) {
  const bytes = new Uint8Array(Buffer.from(data));
  const image = {
    mappings: [{ address: address(START), size: BigInt(bytes.length), source: { offset: fileOffset(0n), size: BigInt(bytes.length) }, permissions: { read: true, write: false, execute: false } }],
    pointers: pointers.map((at) => ({ at: address(START + BigInt(at)), to: address(START), slot: false })), imports: [], choices: [], variableSlots: [], sealed: [], coverage: [],
  } as unknown as Image;
  const between = (start: number, end: number) => used.filter((to) => to >= start && to < end).map((to) => ({ from: 0, to }));
  return { image, memory: new Memory(image, bytes), code: { isData: () => true, addressOf: (at: number) => address(BigInt(at)) }, functions: { referencesTo: between, functionInSlot: () => null, importInSlot: () => null }, pointers: { to: () => [] }, codeTexts: { all: () => [] } } as unknown as OpenImage;
}

function find(data: string | Uint8Array, used: readonly number[], wanted = "", pointers: readonly number[] = []) {
  return findStrings(openData(data, used, pointers), wanted).map(({ address, text }) => [Number(address - START), text]);
}

test("a string of C ends at its zero, and can have another one inside", () => {
  expect(find("\u0001reopen\0abc\0caf\u00e9 \u4e2d\0", [1, 3, 12])).toEqual([[1, "reopen"], [3, "open"], [12, "caf\u00e9 \u4e2d"]]);
  expect(find("one line\0Another Line\0two\0", [], "LINE")).toEqual([[0, "one line"], [9, "Another Line"]]);
});

test("an access with an index does not start another string", async () => {
  // `letter` reads digits[i], here with an address inside of the text, as the compiler does for digits[i + 9].
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/indexed")).bytes();
  bytes[0x32a] = 0x99;
  const { image } = loadImage(bytes) as { image: Image };
  const open = analyzeImage(await openDecoder(), image, await readDebugInfo(image, bytes), bytes);
  expect(findUses(open, { kind: "data", at: address(0x1000199n), size: 1 })).toEqual([]);
  expect(findStrings(open, "abcdef").map(({ text }) => text)).toEqual(["0123456789abcdef"]);
});

test("a short one that only an access with an index uses is there", async () => {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/indexed")).bytes();
  bytes[0x194] = 0;
  const { image } = loadImage(bytes) as { image: Image };
  const open = analyzeImage(await openDecoder(), image, await readDebugInfo(image, bytes), bytes);
  expect(findStrings(open, "").map(({ text }) => text)).toContain("0123");
});

test("a short one that nothing uses is only there for who looks for it", () => {
  expect(find("B c0\0long enough\0", [])).toEqual([[5, "long enough"]]);
  expect(find("B c0\0long enough\0", [], "c0")).toEqual([[0, "B c0"]]);
});

test("one of two or three letters is there for who looks for it, when something uses it", () => {
  expect(find("gc\0B\0mgc\0gc\0", [0, 6], "gc")).toEqual([[0, "gc"], [6, "gc"]]); // nothing uses the others
  expect(find("\\\0", [0], "\\")).toEqual([[0, "\\"]]);
  expect(find("gc\0long enough\0", [0])).toEqual([[3, "long enough"]]);
  expect(find(Uint8Array.of(0x67, 0x63, 0xff, 0), [0], "gc")).toEqual([]); // it has no end
});

test("the strings of Rust and Go have no zero, and each one ends where the next starts", () => {
  expect(find("cannot read file -> Zero", [0, 12, 16])).toEqual([[0, "cannot read "], [12, "file"], [16, " -> Zero"]]);
  expect(find("cannot read file -> Zero\0", [0, 7, 12, 16, 20], "e")).toEqual([[7, "read "], [12, "file"], [20, "Zero"]]);
  expect(find("cannot read file", [0, 12], "file")).toEqual([[12, "file"]]);
});

test("the bytes of an address, and those that are not text, are not strings", () => {
  expect(find("abcdefgh\0", [], "", [0])).toEqual([]);
  expect(find(Uint8Array.of(0x61, 0x62, 0xff, 0x63, 0x64, 0xe4, 0xb8, 0), [])).toEqual([]);
});

test("the text of println! in Rust has its length before it, and the code uses that byte", () => {
  const open = openData("\u0007usage: \u00c0", [0]);
  const text = { address: address(START + 1n), text: "usage: ", code: null };
  expect(usesOfString(open, text)).toMatchObject([{ to: START, kind: "code" }]);
});
