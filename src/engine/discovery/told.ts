import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Corrections, Targets } from "../corrections/corrections.ts";
import type { Memory } from "../memory.ts";
import { readTable } from "./jumpTable.ts";

/** What the user says about starts and jumps, by position. It wins over what the file says and over what the analysis finds. */
export class Told {
  readonly starts: ReadonlyMap<number, boolean>;
  private readonly targets: ReadonlyMap<number, Targets>;

  constructor(private readonly code: Code, private readonly memory: Memory, { starts, targets }: Corrections) {
    // A project from another person can have addresses without code.
    const byPosition = <Value>(values: ReadonlyMap<Address, Value>) => new Map([...values].flatMap(([at, value]) => {
      const position = code.positionOf(at);
      return position === null ? [] : [[position, value] as const];
    }));
    this.starts = byPosition(starts);
    this.targets = byPosition(targets);
  }

  /** null: the user says nothing about the jump at a position. */
  targetsAt(jump: number): { table: Address | null; targets: Address[] } | null {
    const told = this.targets.get(jump);
    if (!told) return null;
    if (told.kind === "addresses") return { table: null, targets: [...told.addresses] };
    return { table: told.table, targets: readTable(this.memory, this.code, told.table, told.entries) ?? [] };
  }
}
