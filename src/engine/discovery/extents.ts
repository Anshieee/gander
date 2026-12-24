import type { CodeExtent } from "../../loaders/index.ts";
import type { Code } from "../code/code.ts";
import { SortedPositions } from "./sorted.ts";

/** Which code the file describes as one function. */
export class Extents {
  private readonly ends = new Map<number, number>();
  private readonly starts: SortedPositions;

  constructor(code: Code, extents: readonly CodeExtent[]) {
    for (const { start, size } of extents) {
      const position = code.positionOf(start);
      if (position !== null) this.ends.set(position, Math.max(this.ends.get(position) ?? 0, position + Number(size)));
    }
    this.starts = SortedPositions.from(this.ends.keys());
  }

  /** The position is after the start of a function and before its end. */
  hasInside(position: number): boolean {
    const start = this.starts.atOrBefore(position);
    return start !== undefined && start !== position && position < this.ends.get(start)!;
  }
}
