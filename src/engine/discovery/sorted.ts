/** Positions in order, without repeats, to look for the closest one. */
export class SortedPositions {
  private constructor(readonly sorted: Int32Array) {}

  static from(positions: Iterable<number>): SortedPositions {
    return new SortedPositions(Int32Array.from(new Set(positions)).sort());
  }

  /** The positions must be in order already, without repeats. */
  static of(sorted: Int32Array): SortedPositions {
    return new SortedPositions(sorted);
  }

  [Symbol.iterator]() {
    return this.sorted.values();
  }

  get size(): number {
    return this.sorted.length;
  }

  /** The positions from `start` to before `end`. */
  between(start: number, end: number): Int32Array {
    return this.sorted.subarray(this.countBefore(start), this.countBefore(end));
  }

  /** Up to `count` positions, after skipping the first ones. */
  slice(skip: number, count: number): Int32Array {
    return this.sorted.subarray(skip, skip + count);
  }

  /** The last position that is not after this one. */
  atOrBefore(position: number): number | undefined {
    return this.sorted[this.countBefore(position + 1) - 1];
  }

  private countBefore(limit: number): number {
    let low = 0;
    let high = this.sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.sorted[middle]! < limit) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}
