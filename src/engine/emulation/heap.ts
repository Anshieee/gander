import type { Target } from "../../debugger/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { readInteger, integerBytes } from "./integers.ts";
import { HEAP_END } from "./layout.ts";

const PAGE = 0x1000n;
const ALIGNMENT = 16n;
/** What malloc refuses. No normal function asks for so much. */
const MAX_SIZE = 2n ** 32n;

/**
 * Gives memory in its own pages, with nothing after it, and never gives the same addresses again. So a
 * function that goes over the end, or that uses memory after `free`, stops there.
 */
export class Heap {
  /** The size of all the memory that it gave, by address. When the program goes back and runs again, it asks for the same. */
  private readonly sizes = new Map<bigint, bigint>();

  constructor(private readonly target: Target) {}

  /** 0: it is too much. */
  async allocate(size: bigint): Promise<bigint> {
    if (size > MAX_SIZE) return 0n;
    const start = await readInteger(this.target, HEAP_END);
    const used = roundUp(size || 1n, ALIGNMENT);
    const pages = roundUp(used, PAGE);
    await Promise.all([
      this.target.map(address(start), pages, { read: true, write: true, execute: false }),
      this.target.write(HEAP_END, integerBytes(start + pages + PAGE)),
    ]);
    const at = start + pages - used; // the end of the memory is the end of the page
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
    const pages = roundUp(roundUp(size || 1n, ALIGNMENT), PAGE);
    await this.target.unmap(address(at - (at % PAGE)), pages);
    return true;
  }
}

const roundUp = (value: bigint, unit: bigint) => ((value + unit - 1n) / unit) * unit;
