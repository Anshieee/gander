import type { Address } from "../../shared/index.ts";
import { readPlace, registerNamed } from "./readVariables.ts";
import type { Tables } from "./tables.ts";
import type { Place } from "./variables.ts";

/** A value that a call gives. Without a register and a parameter, it is the address of the function, for a call through a pointer. `place` counts from the registers of the caller. */
export interface CallArgument {
  /** The register of the parameter. null: the compiler can have taken it away, and then `parameter` says which one it is. */
  register: string | null;
  parameter: number | null;
  place: Place;
}

/** What the calls of the program give to the functions, as far as the compiler could say it. Big programs have millions, so nothing is read before it is needed. */
export class CallSites {
  static readonly empty = new CallSites(null);

  constructor(private readonly tables: Tables | null) {}

  /** The arguments of the call that returns to an address. */
  returningTo(at: Address): CallArgument[] {
    if (!this.tables) return [];
    const { calls, arguments: all } = this.tables;
    let low = 0;
    let high = calls.count;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (calls.wide(middle, 0) < at) low = middle + 1;
      else high = middle;
    }
    if (low === calls.count || calls.wide(low, 0) !== at) return [];
    const first = calls.number(low, 2);
    return Array.from({ length: calls.number(low, 3) }, (_, i) => first + i).map((row) => {
      const register = all.optional(row, 0);
      return { register: register === null ? null : registerNamed(register) ?? null, parameter: all.optional(row, 1), place: readPlace(this.tables!, all, row)! };
    });
  }
}
