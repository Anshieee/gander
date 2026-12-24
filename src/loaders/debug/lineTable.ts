import { type Address, address } from "../../shared/index.ts";

/** A line of source code. The first line is 1. */
export interface SourceLine { file: string; line: number }

/** Which line of the source each address comes from. */
export class LineTable {
  static readonly empty = new LineTable(new BigUint64Array(), () => null);

  /**
   * Each row has the code from its address up to the next row. The rows are in order
   * of address. Of two with the same one, the last counts.
   */
  constructor(private readonly starts: BigUint64Array, private readonly lineOf: (row: number) => SourceLine | null) {}

  /** How many rows it has. */
  get count(): number {
    return this.starts.length;
  }

  /** null: the address has no line, for example because the compiler added the code. */
  at(address: Address): SourceLine | null {
    const next = this.rowAfter(address);
    return next === 0 ? null : this.lineOf(next - 1);
  }

  /** The start of the next row. null: there is none. */
  nextAfter(at: Address): Address | null {
    const start = this.starts[this.rowAfter(at)];
    return start === undefined ? null : address(start);
  }

  private rowAfter(address: Address): number {
    let low = 0;
    let high = this.starts.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.starts[middle]! <= address) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}
