import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { Place } from "../session/place.ts";
import { findPointersTo } from "./pointersTo.ts";

/** Something that refers to a thing: an instruction, or a pointer in the data. */
export interface Use {
  from: Address;
  /** What it refers to, which can be in the middle of the thing. */
  to: Address;
  kind: "code" | "pointer";
}

interface AddressRange { start: Address; size: number }

/**
 * All the uses of what a place shows, in order of address. Only the code that `discover` reached counts,
 * and the jumps inside a function are not uses of it.
 */
export function findUses(open: OpenImage, place: Place): Use[] {
  const { code, memory, functions } = open;
  const ranges = rangesOf(open, place).map(({ start, size }) => ({ start: memory.offsetOf(start)!, size }));
  const found = new Map<Address, Use>();
  for (const { from, to } of functions.references()) {
    for (let i = 0; i < to.length; i++) {
      const at = to[i]!;
      for (const { start, size } of ranges) {
        if (at < start || at >= start + size) continue;
        const address = code.addressOf(from[i]!);
        found.set(address, { from: address, to: memory.addressOf(at), kind: "code" });
      }
    }
  }
  for (const { at, to } of findPointersTo(open, ranges)) found.set(at, { from: at, to, kind: "pointer" });
  return [...found.values()].sort((a, b) => (a.from < b.from ? -1 : 1));
}

/** The addresses that count as the thing in a place. An import has the places of its address and its stubs. */
function rangesOf({ functions, variables }: OpenImage, place: Place): AddressRange[] {
  const imported = functions.importInSlot(place.at) ?? (place.kind === "code" ? functions.importAt(place.function) : null);
  if (imported) {
    const stubs = functions.stubs().find(([name]) => name === imported.name)?.[1] ?? [];
    return [...stubs, ...imported.slots].map((start) => ({ start, size: 1 }));
  }
  if (place.kind === "data") return [{ start: place.at, size: place.size }];
  if (place.kind === "value") return [{ start: place.variable, size: variables.at(place.variable)!.size }];
  const entry = functions.at(place.function)!;
  return entry.kind === "code" ? entry.ranges.map(({ address, size }) => ({ start: address, size })) : [];
}
