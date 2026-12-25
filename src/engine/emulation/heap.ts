import type { Target } from "../../debugger/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { readInteger, integerBytes } from "../run/integers.ts";
import { bytesAfter, findChangeAfter, HEAP_END } from "./layout.ts";

const PAGE = 0x1000n;
const ALIGNMENT = 16n;
/** What malloc refuses. No normal function asks for so much. */
const MAX_SIZE = 2n ** 32n;

/** Something wrote after the end of memory, which `free` sees. `address`: the first byte that changed. */
export class WrittenAfter extends Error {
  constructor(readonly address: Address, readonly size: bigint) { super(); }
}

/**
 * Gives memory in its own pages, with nothing after it, and never gives the same addresses again. So a
 * function that goes over the end, or that uses memory after `free`, stops there.
 */
export class Heap {
  /** The size of all the memory that it gave, by address. When the program goes back and runs again, it asks for the same. */
  private readonly sizes = new Map<bigint, bigint>();

  constructor(private readonly target: Target) {}

  /** `alignment`: a power of 2. 0: it is too much. */
  async allocate(size: bigint, alignment = ALIGNMENT): Promise<bigint> {
    if (size > MAX_SIZE || alignment > PAGE) return 0n;
    const start = await readInteger(this.target, HEAP_END);
    const used = roundUp(size || 1n, alignment > ALIGNMENT ? alignment : ALIGNMENT);
    const pages = roundUp(used, PAGE);
    await Promise.all([
      this.target.map(address(start), pages, { read: true, write: true, execute: false }),
      this.target.write(HEAP_END, integerBytes(start + pages + PAGE)),
    ]);
    const at = start + pages - used; // the end of the memory is the end of the page
    await this.target.write(address(at + size), bytesAfter(Number(size)));
    this.sizes.set(at, size);
    return at;
  }

  /** null: malloc did not give this address. */
  sizeOf(at: bigint): bigint | null {
    return this.sizes.get(at) ?? null;
  }

  /** false: there is no memory of malloc at the address, or something freed it. */
  async free(at: Address): Promise<boolean> {
    const size = this.sizeOf(at);
    if (size === null || (await this.target.read(at, 1)) === null) return false;
    const after = await this.findWrittenAfter(at, size);
    if (after) throw after;
    const pages = roundUp(roundUp(size || 1n, ALIGNMENT), PAGE);
    await this.target.unmap(address(at - (at % PAGE)), pages);
    return true;
  }

  /** The memory that is not free yet and that the function wrote after. */
  async findAllWrittenAfter(): Promise<WrittenAfter[]> {
    const all = await Promise.all(Array.from(this.sizes, ([at, size]) => this.findWrittenAfter(at, size)));
    return all.filter((found) => found !== null);
  }

  /** null: also when the memory is free. */
  private async findWrittenAfter(at: bigint, size: bigint): Promise<WrittenAfter | null> {
    const count = bytesAfter(Number(size)).length;
    const bytes = count === 0 ? null : await this.target.read(address(at + size), count);
    const index = bytes ? findChangeAfter(bytes) : -1;
    return index < 0 ? null : new WrittenAfter(address(at + size + BigInt(index)), size);
  }
}

const roundUp = (value: bigint, unit: bigint) => ((value + unit - 1n) / unit) * unit;
