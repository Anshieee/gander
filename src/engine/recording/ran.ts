import type { RecordedBlock } from "../../debugger/index.ts";
import type { Mapping } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { CodeFunction } from "../discovery/function.ts";
import { type Block, findBlocks } from "../listing/blocks.ts";
import type { OpenImage } from "../openImage.ts";

/** How many times each instruction of an image ran. */
export class Ran {
  /** Where the number changes, in order. `times` is from there until the next one. */
  private readonly starts: Address[];
  private readonly times: number[] = [];

  constructor(mappings: readonly Mapping[], blocks: readonly RecordedBlock[]) {
    const changes = new Map<Address, number>();
    const change = (at: Address, by: number) => changes.set(at, (changes.get(at) ?? 0) + by);
    const code = mappings.filter(({ permissions }) => permissions.execute);
    for (const { offset, size, times } of blocks) {
      const mapping = code.find(({ source }) => source && offset >= source.offset && offset < source.offset + source.size);
      if (!mapping) continue; // the program made other memory of the file run
      const at = (mapping.address + BigInt(offset) - mapping.source!.offset) as Address;
      change(at, times);
      change((at + BigInt(size)) as Address, -times);
    }
    this.starts = [...changes.keys()].sort((a, b) => (a < b ? -1 : 1));
    let now = 0;
    for (const start of this.starts) this.times.push((now += changes.get(start)!));
  }

  at(address: Address): number {
    return this.times[this.countBefore(address + 1n) - 1] ?? 0;
  }

  /** The code that ran, in pieces without anything in the middle that did not. */
  *pieces(): Generator<{ start: Address; end: Address }> {
    for (const [i, start] of this.starts.entries()) if (this.times[i]! > 0) yield { start, end: this.starts[i + 1]! };
  }

  /** How many of `starts` are before an address. */
  private countBefore(address: bigint): number {
    let low = 0;
    let high = this.starts.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.starts[middle]! < address) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}

/** The blocks of a function with how many times each one ran, in each recording. */
export interface RanFunction { function: CodeFunction; blocks: { block: Block; times: number[] }[] }

/** The functions with code that ran in some of the recordings, in order of address. */
export function findRan({ code, functions }: OpenImage, recordings: readonly Ran[]): RanFunction[] {
  const found = new Map<Address, CodeFunction>();
  const seen = new Set<Address>();
  for (const ran of recordings) for (const { start, end } of ran.pieces()) {
    // The code can go on into the next function without a jump. Only code of the linker is in no function.
    for (let part = functions.partOf(start) ?? functions.nextStart(start); part !== null && part < end; part = functions.nextStart(part)) {
      if (seen.has(part)) continue;
      seen.add(part);
      const entry = functions.at(part)!;
      if (entry.kind === "code") found.set(entry.address, entry);
    }
  }
  return [...found.values()].sort((a, b) => (a.address < b.address ? -1 : 1))
    .map((entry) => ({ function: entry, blocks: findBlocks(code, entry).map((block) => ({ block, times: recordings.map((ran) => ran.at(block.first)) })) }));
}
