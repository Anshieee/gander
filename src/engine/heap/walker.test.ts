import { expect, test } from "bun:test";
import { type FileOffset, address } from "../../shared/index.ts";
import type { Mapping } from "../../loaders/index.ts";
import { Memory } from "../memory.ts";
import { type HeapBlock, readHeaps } from "./readHeaps.ts";

const START = 0x10000n;
const PAGE = 0x1000;
const USED = 1;

/** The heap in memory of `size` bytes: each row is where a block starts and the word with its size. `words` are other values. */
function heap(size: number, blocks: readonly (readonly [number, number])[], words: readonly (readonly [number, number])[] = [], kept = size): HeapBlock[] {
  const view = new DataView(new ArrayBuffer(size));
  for (const [at, word] of [...blocks.map(([at, word]) => [at + 8, word] as const), ...words]) view.setBigUint64(at, BigInt(word), true);
  const bytes = new Uint8Array(view.buffer, 0, kept);
  const mapping: Mapping = { address: address(START), size: BigInt(size), source: { offset: 0n as FileOffset, size: BigInt(kept) }, permissions: { read: true, write: true, execute: false } };
  const image = { mappings: [mapping], pointers: [], imports: [], choices: [], variableSlots: [], coverage: [] } as unknown as ConstructorParameters<typeof Memory>[0];
  return readHeaps({ image, memory: new Memory(image, bytes) } as unknown as Parameters<typeof readHeaps>[0]).flatMap((found) => found.blocks);
}
const states = (blocks: readonly HeapBlock[]) => blocks.map(({ address: at, state }) => [Number(at - START) - 16, state]);

test("the marks at the end of a heap that goes on in another place are not a broken block", () => {
  const end = PAGE - 0x20;
  // Two marks of the program; those of a thread, after a block that is free; and only the last one of a thread.
  expect(states(heap(PAGE, [[0, 0x40 | USED], [0x40, (end - 0x40) | USED], [end, 0x11], [end + 16, 0x11]]))).toEqual([[0, "used"], [0x40, "used"]]);
  expect(states(heap(PAGE, [[0, 0x40 | USED], [0x40, (end - 0x40) | USED], [end, 0x10], [end + 16, USED]], [[end, end - 0x40]]))).toEqual([[0, "used"], [0x40, "free"]]);
  expect(states(heap(PAGE, [[0, 0x40 | USED], [0x40, (end - 0x30) | USED], [end + 16, USED]]))).toEqual([[0, "used"], [0x40, "used"]]);
  // After the marks there can be memory of another part of the program, and then the rest of the heap.
  expect(states(heap(2 * PAGE, [[0, 0x40 | USED], [0x40, (end - 0x40) | USED], [end, 0x11], [end + 16, 0x11], [PAGE + 0x80, 0x80 | USED], [PAGE + 0x100, (PAGE - 0x100) | USED]]))).toEqual([[0, "used"], [0x40, "used"], [PAGE + 0x80, "used"], [PAGE + 0x100, "top"]]);
  // In the middle of a page it is a size that something wrote.
  const inside = heap(PAGE, [[0, 0x290 | USED], [0x290, 0x40 | USED], [0x2d0, 0x11], [0x2e0, 0x11], [0x2f0, (PAGE - 0x2f0) | USED]]);
  expect(states(inside)).toEqual([[0, "used"], [0x290, "used"], [0x2d0, "broken"], [0x2f0, "top"]]);
});

test("a heap with many blocks and more than one broken place is read once", () => {
  const count = 200_000;
  const blocks = Array.from({ length: count }, (_, i) => [i * 0x20, 0x20 | USED] as const);
  const broken = [20, count / 2];
  const found = heap((count + 128) * 0x20, [...blocks, [count * 0x20, (128 * 0x20) | USED]], broken.map((i) => [i * 0x20 + 8, 0x4f4f]));
  expect(found.slice(19, 22).map(({ state }) => state)).toEqual(["used", "broken", "used"]);
  expect([found.at(-1)!.state, Number(found[21]!.address - START) - 16]).toEqual(["top", (count / 2 + 1) * 0x20]);
}, 2000);

test("a heap in a dump that was cut is not broken where the dump ends", () => {
  const blocks = Array.from({ length: 10 }, (_, i) => [i * 0x40, 0x40 | USED] as const);
  const found = heap(4 * PAGE, [...blocks, [0x280, 0x2000 | USED], [0x2280, (4 * PAGE - 0x2280) | USED]], [], PAGE);
  expect(found.map(({ state, problem }) => [state, problem])).toEqual(Array(11).fill(["used", null]));
});

/** A cache that is not the first block, because several threads share a heap: 0x300 bytes with 76 lists, or 0x290 with 64. */
function withCache(size: 0x300 | 0x290, number: (list: number) => number, first: readonly (readonly [number, number])[]) {
  const lists = size === 0x300 ? 76 : 64;
  const start = 0x40 + 16;
  const numbers = Array.from({ length: lists / 4 }, (_, i) => [start + i * 8, [0, 1, 2, 3].reduce((word, part) => word + number(i * 4 + part) * 2 ** (part * 16), 0)] as const);
  const after = 0x40 + size;
  return heap(PAGE, [[0, 0x40 | USED], [0x40, size | USED], [after, 0x20 | USED], [after + 0x20, 0x20 | USED], [after + 0x40, 0x40 | USED], [after + 0x80, (PAGE - after - 0x80) | USED]], [
    ...numbers, ...first.map(([list, block]) => [start + lists * 2 + list * 8, Number(START) + after + block + 16] as const),
  ]).filter(({ state }) => state === "cached").map(({ address: at }) => Number(at - START) - 16 - after);
}

test("the cache of a thread can be in the middle of a heap, and since glibc 2.42 it says how many blocks still fit", () => {
  expect(withCache(0x290, (list) => (list === 0 ? 1 : 0), [[0, 0x20]])).toEqual([0x20]);
  expect(withCache(0x300, (list) => (list === 0 || list === 2 ? 6 : 7), [[0, 0], [2, 0x40]])).toEqual([0, 0x40]);
});

test("a block of the program with the size of a cache is not one", () => {
  // Its pointers are to blocks of another size than that of the list, or the numbers do not agree with them.
  expect(withCache(0x290, (list) => (list === 5 ? 1 : 0), [[5, 0]])).toEqual([]);
  expect(withCache(0x290, () => 0, [[0, 0]])).toEqual([]);
});
