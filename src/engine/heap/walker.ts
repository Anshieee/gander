import { type Address, address } from "../../shared/index.ts";
import { isCache } from "./cachedBlocks.ts";
import type { Heap, HeapBlock } from "./readHeaps.ts";

/** Before what `malloc` gives there are 8 bytes of the block before it, and the size of this one. */
const HEADER = 16;
const SMALLEST = 0x20;
const PAGE = 0x1000;
/** The bits of a size that say other things. */
const PREVIOUS_IN_USE = 1n;
const FROM_MMAP = 2n;
const FLAGS = 15n;
/** The memory of a thread has a heap that starts at a multiple of this. */
const THREAD_HEAP = 0x4000000n;
/** Fewer sizes one after another happen by chance, when they do not end where the memory does. */
const MIN_BLOCKS = 8;

/** `end`: where the blocks stop. `why`: that is the end of the memory, the end marks of glibc, the end of a dump that was cut, or a size that no block can have. */
interface Walk { places: number[]; end: number; why: "memory" | "marks" | "cut" | "broken" }

/** Reads the heap in one range of memory. Except for `start`, everything here is a distance from its start. */
export class Walker {
  /** One for each place where a block can start: whether the blocks from there are right up to an end. */
  private whole: Uint8Array | null = null;

  /** `view` has fewer bytes than `size` when the dump was cut. */
  constructor(private readonly start: Address, private readonly size: number, private readonly view: DataView) {}

  read(): Heap | null {
    const { start } = this;
    const end = address(start + BigInt(this.size));
    if (this.view.byteLength < SMALLEST) return null;
    const mapped = this.mappedBlocks();
    if (mapped.length > 0) return { start, end, kind: "mmap", blocks: mapped };
    // Its start has other things in the heap of a thread, and the one of the program can start in the middle of a page.
    for (let at = 0; at < PAGE && at + HEADER <= this.view.byteLength; at += HEADER) {
      if ((this.word(at + 8) & PREVIOUS_IN_USE) === 0n) continue;
      const { places, why } = this.walk(at);
      const isEnough = why === "memory" || why === "marks" ? places.length > 1 : places.length >= MIN_BLOCKS || (places.length > 1 && isCache(this.sizeAt(at)!));
      if (isEnough) return { start: address(start + BigInt(at)), end, kind: at > 0 && start % THREAD_HEAP === 0n ? "thread" : "program", blocks: this.describe(at) };
    }
    return null;
  }

  /** `malloc` asks the system for each large block, and they can be one after another. */
  private mappedBlocks(): HeapBlock[] {
    const blocks: HeapBlock[] = [];
    for (let at = 0; at + HEADER <= this.view.byteLength;) {
      const size = this.word(at + 8);
      const real = size & ~FLAGS;
      if ((size & FLAGS) !== FROM_MMAP || real === 0n || real % BigInt(PAGE) !== 0n || BigInt(at) + real > this.size || this.word(at) !== 0n) break;
      blocks.push({ address: this.given(at), size: Number(real) - HEADER, state: "used", problem: null });
      at += Number(real);
    }
    return blocks;
  }

  private walk(from: number): Walk {
    const places: number[] = [];
    for (let at = from; ;) {
      if (at === this.size) return { places, end: at, why: "memory" };
      if (at + HEADER > this.view.byteLength) return { places, end: at, why: "cut" };
      if (this.marksAt(at) !== null) return { places, end: at, why: "marks" };
      const size = this.sizeAt(at);
      if (size === null) return { places, end: at, why: "broken" };
      places.push(at);
      at += size;
    }
  }

  private describe(from: number): HeapBlock[] {
    const blocks: HeapBlock[] = [];
    for (let start: number | null = from; start !== null;) {
      const { places, end, why }: Walk = this.walk(start);
      for (const at of places) blocks.push(this.blockAt(at));
      if (why === "memory" || why === "cut") break;
      if (why === "broken") blocks.push({ address: this.given(end), size: 0, state: "broken", problem: `its size is 0x${this.word(end + 8).toString(16)}, which no block can have` });
      // The heap goes on after the marks when another part of the program took the memory next to it.
      start = this.nextWhole(why === "marks" ? end + this.marksAt(end)! : end + HEADER);
    }
    return blocks;
  }

  private blockAt(at: number): HeapBlock {
    const size = this.sizeAt(at)!;
    const next = at + size;
    // A block can use the first 8 bytes of the next one.
    const block = { address: this.given(at), size: size - 8, problem: null };
    if (next === this.size) return { ...block, size: size - HEADER, state: "top" };
    // The next one says if this one is free, but not when something wrote over it.
    if ((this.sizeAt(next) === null && this.marksAt(next) === null) || (this.word(next + 8) & PREVIOUS_IN_USE) !== 0n) return { ...block, state: "used" };
    const before = this.word(next);
    return { ...block, state: "free", problem: before === BigInt(size) ? null : `the next block says that this one is free and has 0x${before.toString(16)} bytes, and it has 0x${size.toString(16)}` };
  }

  /** The first place from where the blocks are right up to an end. */
  private nextWhole(from: number): number | null {
    this.whole ??= this.findWhole();
    const found = this.whole.indexOf(1, from / HEADER);
    return found < 0 ? null : found * HEADER;
  }

  private findWhole(): Uint8Array {
    const whole = new Uint8Array(Math.floor(this.view.byteLength / HEADER));
    for (let i = whole.length - 1; i >= 0; i--) {
      const size = this.sizeAt(i * HEADER);
      if (size === null) continue;
      const next = i * HEADER + size;
      if (next === this.size || whole[next / HEADER] === 1 || this.marksAt(next) !== null) whole[i] = 1;
    }
    return whole;
  }

  /**
   * How many bytes the marks have that glibc puts at the end of a heap when it goes on in another place. They are blocks that are too small:
   * two of 0x10 bytes, or one of 0x10 and one of 0 in the heap of a thread, or only the one of 0. The end of a page comes after them.
   */
  private marksAt(at: number): number | null {
    if (at + HEADER > this.view.byteLength) return null;
    const size = this.word(at + 8);
    if (size === PREVIOUS_IN_USE) return (at + HEADER) % PAGE === 0 ? HEADER : null;
    if ((size & ~PREVIOUS_IN_USE) !== 0x10n || (at + 2 * HEADER) % PAGE !== 0 || at + 2 * HEADER > this.view.byteLength) return null;
    return (this.word(at + HEADER + 8) & ~0x10n) === PREVIOUS_IN_USE ? 2 * HEADER : null;
  }

  /** null: no block can have it. */
  private sizeAt(at: number): number | null {
    if (at + HEADER > this.view.byteLength) return null;
    // A heap can have a hundred million places, so this makes no bigint.
    const low = this.view.getUint32(at + 8, true);
    const size = this.view.getUint32(at + 12, true) * 2 ** 32 + low - (low & 15);
    return (low & 10) !== 0 || size < SMALLEST || size > this.size - at ? null : size;
  }

  private word(at: number): bigint {
    return this.view.getBigUint64(at, true);
  }

  private given(at: number): Address {
    return address(this.start + BigInt(at + HEADER));
  }
}
