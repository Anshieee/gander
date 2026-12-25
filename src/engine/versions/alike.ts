import type { Address } from "../../shared/index.ts";
import { type CodeShape, mix, RUN } from "./codeShape.ts";

/** Finds the functions that have code in common with another one, wherever it is in them. */
export class Alike {
  private readonly sizes = new Map<Address, number>();
  private readonly byRun = new Map<number, Address[]>();

  constructor(shapes: Iterable<readonly [Address, CodeShape]>) {
    for (const [at, shape] of shapes) {
      const runs = runsOf(shape);
      this.sizes.set(at, runs.size);
      for (const run of runs) {
        const known = this.byRun.get(run);
        if (known) known.push(at);
        else this.byRun.set(run, [at]);
      }
    }
  }

  /** The part of the runs of instructions of the longer one that both have, for each function that has some of them. */
  to(shape: CodeShape): ReadonlyMap<Address, number> {
    const runs = runsOf(shape);
    const found = new Map<Address, number>();
    for (const run of runs) for (const at of this.byRun.get(run) ?? []) found.set(at, (found.get(at) ?? 0) + 1);
    for (const [at, shared] of found) found.set(at, shared / Math.max(runs.size, this.sizes.get(at)!));
    return found;
  }
}

/** A function that is shorter than a run is one. */
const runsOf = ({ hashes }: CodeShape) => new Set(Array.from({ length: Math.max(hashes.length - RUN + 1, 1) }, (_, i) => hashes.subarray(i, i + RUN).reduce(mix, 0)));
