import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import { referenceText } from "../listing/reference.ts";
import { analyzeImage } from "../openImage.ts";
import { createDataRow, describeData, placeOfRow, sizeOfData } from "./dataRows.ts";

const decoder = await openDecoder();

async function open(name: string, change: (bytes: Uint8Array) => void = () => {}) {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf", name)).bytes();
  change(bytes);
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const opened = analyzeImage(decoder, loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
  /** The row with an address, and its texts. */
  const rowAt = (at: bigint, width = 16) => {
    const mapping = opened.memory.mappingOf(address(at))!;
    const { pointers, bytes, ...row } = createDataRow(opened, mapping, width, placeOfRow(mapping, width, address(at)).index);
    return { ...row, bytes: bytes.toHex(), pointers: pointers.map(({ at, reference }) => [at, referenceText(reference)]) };
  };
  return { opened, rowAt };
}

test("rows start at round addresses, also when the memory starts or ends inside one", async () => {
  // This mapping has the 8 bytes from 0x3538.
  const { opened, rowAt } = await open("types.so");
  expect(rowAt(0x3538n) as object).toEqual({
    address: 0x3538n, skip: 8, bytes: "0300000005000000", inFile: 8, fileBytes: null, relocations: [], section: ".data", pointers: [], comments: [],
    names: [{ at: 0x3538n, name: "total" }, { at: 0x353cn, name: "count.calls" }],
  });
  expect(rowAt(0x3538n, 8)).toMatchObject({ address: 0x3538n, skip: 0 });

  const mapping = opened.memory.mappingOf(address(0x2410n))!; // to 0x3000
  expect(placeOfRow(mapping, 16, address(0n))).toEqual({ index: 0, total: 0xbf });
  expect(placeOfRow(mapping, 16, address(0x2510n))).toEqual({ index: 0x10, total: 0xbf });
  expect(placeOfRow(mapping, 16, address(2n ** 64n - 1n))).toEqual({ index: 0xbe, total: 0xbf });
});

test("the bytes of a place start there, and end where the user says", async () => {
  const { opened } = await open("types.so");
  const { bytes, ...rest } = describeData(opened, address(0x353cn), 4);
  expect({ ...rest, bytes: bytes.toHex() }).toMatchObject({ address: 0x353cn, bytes: "05000000", inFile: 4, names: [{ at: 0x353cn, name: "count.calls" }] });
});

test("memory that is not in the file is zeros", async () => {
  const { rowAt } = await open("hello");
  expect(rowAt(0x1002930n)).toMatchObject({ bytes: `7617000100000000${"00".repeat(8)}`, inFile: 8 });
  expect(rowAt(0x1002940n)).toMatchObject({ bytes: "00".repeat(16), inFile: 0 });
});

test("a pointer is what the system writes", async () => {
  const types = await open("types.so");
  expect(types.rowAt(0x2510n).pointers as unknown[]).toEqual([[0x2510n, "total"]]);
  expect(types.rowAt(0x2530n).pointers as unknown[]).toEqual([[0x2530n, "import read_item"]]);
  expect((await open("switches.so")).rowAt(0x2780n).pointers as unknown[]).toEqual([[0x2780n, "sub_1730"]]);
});

test("a value is a pointer to a function or a string only in an image that never moves", async () => {
  const write = (at: number, value: bigint) => (bytes: Uint8Array) => new DataView(bytes.buffer).setBigUint64(at, value, true);
  expect((await open("hello", write(0x780, 0x1001690n))).rowAt(0x1002780n).pointers as unknown[]).toEqual([[0x1002780n, "main"]]);
  expect((await open("records", write(0x678, 0x1000670n))).rowAt(0x1000678n).pointers as unknown[]).toEqual([[0x1000678n, '"open"']]);
  expect((await open("records", write(0x678, 0x1000671n))).rowAt(0x1000678n).pointers).toEqual([]); // three letters can be a number
  expect((await open("hello", write(0x784, 0x1001690n))).rowAt(0x1002780n).pointers).toEqual([]);
  expect((await open("types.so", write(0x538, 0x1390n))).rowAt(0x3538n).pointers).toEqual([]);
});

test("the size of data comes from its symbol, or from what is there", async () => {
  const types = (await open("types.so")).opened;
  expect(sizeOfData(types, address(0x3538n))).toBe(4); // total
  expect(sizeOfData(types, address(0x2510n))).toBe(8); // a pointer
  const { opened } = await open("hello");
  expect(sizeOfData(opened, address(0x10005b8n))).toBe(4); // "%d\n" and its zero
  expect(sizeOfData(opened, address(0x1002940n))).toBe(1);
});
