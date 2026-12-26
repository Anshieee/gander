import { type Address, address } from "../../shared/index.ts";
import type { Memory } from "../memory.ts";
import type { Heap, HeapBlock } from "./readHeaps.ts";

/** The cache of a thread is a block: a number for each list, and then where each one starts. */
interface Layout { lists: number; numberSize: 1 | 2; /** The numbers say how many more blocks fit, and not how many there are. */ countsFree: boolean }

/** By the size of the block with its header: since glibc 2.42, since 2.30 and since 2.26. */
const LAYOUTS: Readonly<Record<number, Layout>> = {
  0x300: { lists: 76, numberSize: 2, countsFree: true },
  0x290: { lists: 64, numberSize: 2, countsFree: false },
  0x250: { lists: 64, numberSize: 1, countsFree: false },
};
/** Each of these lists has the blocks of one size. The ones after them have larger blocks. */
const SMALL_LISTS = 64;
const sizeOfList = (list: number) => 0x20 + list * 0x10;

/** Whether a block with this size, and its header, can be the cache. The heap of a thread starts with it. */
export const isCache = (size: number) => size in LAYOUTS;

/** The blocks that wait in the caches of the threads. A cache can be in any heap, and so can its blocks. */
export function cachedBlocks(memory: Memory, heaps: readonly Heap[]): Set<Address> {
  const sizes = new Map(heaps.flatMap(({ blocks }) => blocks.map(({ address, size }) => [address, size + 8] as const)));
  const found = new Set<Address>();
  for (const { blocks } of heaps) {
    for (const [i, block] of blocks.entries()) {
      const layout = block.state === "used" ? LAYOUTS[block.size + 8] : undefined;
      if (!layout) continue;
      const lists = readLists(memory, block, layout);
      // The first block of a heap is a cache, also when something wrote over it.
      if (i > 0 && !isRight(lists, sizes, layout)) continue;
      for (const { first } of lists) follow(memory, first, sizes, found);
    }
  }
  return found;
}

interface List { number: number; first: Address }

function readLists(memory: Memory, { address: start, size }: HeapBlock, { lists, numberSize }: Layout): List[] {
  const bytes = memory.read(start, size);
  if (bytes.length < size) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Array.from({ length: lists }, (_, i) => ({
    number: numberSize === 1 ? view.getUint8(i) : view.getUint16(i * 2, true),
    first: address(view.getBigUint64(lists * numberSize + i * 8, true)),
  }));
}

/** Another block of the program can have the same size, so each list must have the number and the blocks of a cache. */
function isRight(lists: readonly List[], sizes: ReadonlyMap<Address, number>, { countsFree }: Layout): boolean {
  const empty = countsFree ? Math.max(...lists.map(({ number }) => number)) : 0;
  return lists.every(({ number, first }, i) => {
    if ((number === empty) !== (first === 0n)) return false;
    const size = sizes.get(first);
    return first === 0n || (size !== undefined && (i < SMALL_LISTS ? size === sizeOfList(i) : size >= sizeOfList(SMALL_LISTS)));
  });
}

function follow(memory: Memory, first: Address, blocks: ReadonlyMap<Address, unknown>, found: Set<Address>): void {
  for (let at = first; blocks.has(at) && !found.has(at);) {
    found.add(at);
    const next = memory.readPointer(at);
    if (next === null) return;
    // Since glibc 2.32 the address of the next one is mixed with the place where it is.
    const mixed = address(next ^ (at >> 12n));
    at = mixed === 0n || blocks.has(mixed) ? mixed : next;
  }
}
