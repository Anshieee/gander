import type { Region } from "../../debugger/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { placeOfRow } from "../data/dataRows.ts";
import type { Rows } from "../session/rows.ts";
import { integerOf } from "./integers.ts";
import { type MemorySource, PageMemory } from "./pageMemory.ts";

const POINTER_SIZE = 8;

/** Bytes of the memory of code that runs, for one line of the screen. */
export interface MemoryRow {
  address: Address;
  /** Empty when the memory cannot be read. */
  bytes: Uint8Array;
  /** The bytes that are not the same as in the stop before, by their place in the row. */
  changed: readonly number[];
  names: readonly { at: Address; name: string }[];
  /** `value`: where it points to. */
  pointers: readonly { at: Address; value: string; meaning: string }[];
}

export interface MemoryView extends Rows<MemoryRow> {
  /** Such as "[heap]", or the name of a file. */
  region: string;
}

/** What the owner of the code knows about its addresses. */
interface Names {
  /** The thing that starts at an address. */
  startingAt(at: Address): string | null;
  /** What a number means when it is an address. */
  meaningOf(value: bigint): string | null;
  regionName(region: Region): string;
}

/** The memory of code that does not run now, as the screen shows it. */
export class LiveMemory {
  private now: PageMemory;
  private before: PageMemory | null = null;
  private known: Promise<readonly Region[]> | null = null;

  constructor(source: MemorySource, private readonly readRegions: () => Promise<readonly Region[]>, private readonly names: Names) {
    this.now = new PageMemory(source);
  }

  /** The code ran and stopped again. `memory`: what was read already since then. */
  stopped(memory: PageMemory): void {
    this.before = this.now;
    this.now = memory;
    this.known = null;
  }

  async regionOf(at: bigint): Promise<Region | null> {
    return (await this.regions()).find(({ start, end }) => at >= start && at < end) ?? null;
  }

  /** The bytes that were read already. For the others, `settle` does the work again. */
  read(at: Address, size: number): Uint8Array {
    return this.now.read(at, size);
  }

  /** Makes something out of the memory, again and again until nothing that it reads is missing. */
  async settle<T>(make: (regions: readonly Region[]) => T): Promise<T> {
    const regions = await this.regions();
    for (;;) {
      const made = make(regions);
      if (!(await this.now.loadMissing())) return made;
    }
  }

  /** The rows of the region that has the address `inside`. null: there is no memory. */
  async view(inside: Address, around: Address, margin: number, width: number): Promise<MemoryView | null> {
    const region = await this.regionOf(inside);
    if (!region) return null;
    const size = region.end - region.start;
    const { index, total } = placeOfRow({ address: region.start, size }, width, around);
    const first = Math.max(0, index - margin);
    const count = Math.min(total - first, 2 * margin);
    const start = region.start + BigInt(first * width); // a region starts at a page
    for (let at = start; at < start + BigInt(count * width); at += BigInt(width)) this.now.read(at, 1);
    await this.now.loadMissing();
    const regions = await this.regions();
    return {
      first, total, region: this.names.regionName(region),
      rows: Array.from({ length: count }, (_, i) => this.row(address(start + BigInt(i * width)), width, regions)),
    };
  }

  private row(start: Address, width: number, regions: readonly Region[]): MemoryRow {
    const bytes = this.now.read(start, width);
    const before = this.before?.read(start, width) ?? bytes;
    const pointers: MemoryRow["pointers"][number][] = [];
    for (let i = 0; i + POINTER_SIZE <= bytes.length; i += POINTER_SIZE) {
      const value = integerOf(bytes.subarray(i, i + POINTER_SIZE));
      const region = regions.find((region) => value >= region.start && value < region.end);
      if (region) pointers.push({ at: address(start + BigInt(i)), value: `0x${value.toString(16)}`, meaning: this.names.meaningOf(value) ?? this.names.regionName(region) });
    }
    return {
      address: start, bytes, pointers,
      changed: Array.from(bytes.keys()).filter((i) => i < before.length && before[i] !== bytes[i]),
      names: Array.from(bytes, (_, i) => address(start + BigInt(i))).flatMap((at) => {
        const name = this.names.startingAt(at);
        return name === null ? [] : { at, name };
      }),
    };
  }

  private regions(): Promise<readonly Region[]> {
    return (this.known ??= this.readRegions());
  }
}
