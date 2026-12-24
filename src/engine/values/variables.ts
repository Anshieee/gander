import type { DebugInfo, TypeId } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Memory } from "../memory.ts";
import type { Names } from "../names.ts";
import { shapeOf, sizeOf } from "./shape.ts";

/** A variable that is always at the same address. */
export interface FixedVariable { address: Address; size: number; name: string | null; type: TypeId }

/** Finds the variable that has an address. */
export class Variables {
  /** In the order of their addresses. */
  private readonly all: FixedVariable[] = [];

  constructor({ globals, functions, types }: DebugInfo, memory: Memory, private readonly names: Names) {
    const byAddress = new Map<Address, FixedVariable>();
    for (const { name, type, places: [first] } of [...globals, ...functions.flatMap(({ locals }) => locals)]) {
      if (first?.place.kind !== "address" || type === null || byAddress.has(first.place.address)) continue;
      const { address } = first.place;
      const mapping = memory.mappingOf(address);
      // `extern int list[]` has no size in its type.
      const size = sizeOf(types, shapeOf(types, type)) ?? names.sizeAt(address);
      if (!mapping || !size) continue;
      byAddress.set(address, { address, size: Math.min(size, Number(mapping.address + mapping.size - address)), name, type });
    }
    this.all = [...byAddress.values()].sort((a, b) => (a.address < b.address ? -1 : 1));
  }

  at(at: Address): FixedVariable | null {
    let low = 0;
    let high = this.all.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.all[middle]!.address <= at) low = middle + 1;
      else high = middle;
    }
    const found = this.all[low - 1];
    return found && at < found.address + BigInt(found.size) ? { ...found, name: this.names.given(found.address) ?? found.name } : null;
  }
}
