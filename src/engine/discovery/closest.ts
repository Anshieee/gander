import { type Address, address } from "../../shared/index.ts";

export const sortAddresses = (addresses: Iterable<Address>) => BigUint64Array.from(addresses).sort();

/** The last range that starts before a position has it, and belongs to the function that starts at `first`. */
export function isInRanges(ranges: Int32Array, first: number, position: number): boolean {
  let low = 0;
  let high = ranges.length / 2;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (ranges[2 * middle]! <= position) low = middle + 1;
    else high = middle;
  }
  return low > 0 && ranges[2 * low - 2]! >= first && position < ranges[2 * low - 1]!;
}

/** Finds the first address after another one. */
export function findNext(sorted: BigUint64Array): (after: Address) => Address | null {
  return (after) => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sorted[middle]! <= after) low = middle + 1;
      else high = middle;
    }
    return low < sorted.length ? address(sorted[low]!) : null;
  };
}
