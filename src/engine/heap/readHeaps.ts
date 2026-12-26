import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { cachedBlocks } from "./cachedBlocks.ts";
import { Walker } from "./walker.ts";

/** A block of `malloc`. */
export interface HeapBlock {
  /** What `malloc` gave. */
  address: Address;
  /** How many bytes the program can use. */
  size: number;
  /** "cached": the program freed it, and it waits in the cache of a thread. A small one that waits in another list looks used. "top": memory that no block has yet. "broken": something wrote over its size. */
  state: "used" | "cached" | "free" | "top" | "broken";
  /** Why the heap is wrong here. Most times the block before it wrote too much. */
  problem: string | null;
}

export interface Heap { start: Address; end: Address; kind: "program" | "thread" | "mmap"; blocks: readonly HeapBlock[] }

/** The heaps of glibc in the memory of a process. They need no symbols, because the sizes of the blocks lead from one to the next up to the end. */
export function readHeaps({ image, memory }: Pick<OpenImage, "image" | "memory">): Heap[] {
  const heaps = image.mappings.filter(({ permissions }) => permissions.write).flatMap(({ address, size }) => {
    const bytes = memory.read(address, Infinity);
    return new Walker(address, Number(size), new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)).read() ?? [];
  });
  const cached = cachedBlocks(memory, heaps);
  return heaps.map((heap) => ({ ...heap, blocks: heap.blocks.map((block) => (block.state === "used" && cached.has(block.address) ? { ...block, state: "cached" } : block)) }));
}
