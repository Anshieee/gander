import { addToHash, FIRST_HASH, fixedRanges, hashWhole, type Part } from "./library.ts";
import type { Program } from "./program.ts";

/** The functions that have the same size and their links at the same places, by the hash of the other bytes. */
interface Shape { size: number; ranges: readonly (readonly [number, number])[]; byHash: Map<number, number[]> }

/** Finds the functions of libraries that have the same bytes as one of the program. */
export class Candidates {
  /** By the hash of their first bytes. The place in the list is how many bytes. Many versions of a function have one shape, so its bytes are read once. */
  private readonly byStart: Map<number, Map<string, Shape>>[] = [];

  /** null: a thing that has no bytes. */
  constructor(private readonly program: Program, private readonly parts: readonly (Part | null)[]) {
    for (const [number, part] of parts.entries()) {
      if (part?.kind !== "code" || part.fixed === 0) continue;
      const { start, size, links, hash } = part;
      const hashes = (this.byStart[start.size] ??= new Map());
      let shapes = hashes.get(start.hash);
      if (!shapes) hashes.set(start.hash, shapes = new Map());
      const ranges = fixedRanges(size, links);
      const key = `${size} ${ranges.join()}`;
      let shape = shapes.get(key);
      if (!shape) shapes.set(key, shape = { size, ranges, byHash: new Map() });
      const same = shape.byHash.get(hash);
      if (same) same.push(number);
      else shape.byHash.set(hash, [number]);
    }
  }

  /** The numbers of the parts that can be the function at a place. */
  at(place: number): number[] {
    const there = this.program.at(place);
    if (!there) return [];
    const { bytes, offset } = there;
    const found: number[] = [];
    let hash = FIRST_HASH;
    for (let length = 0; length < this.byStart.length && offset + length <= bytes.length; length++) {
      if (length > 0) hash = addToHash(hash, bytes[offset + length - 1]!);
      for (const { size, ranges, byHash } of this.byStart[length]?.get(hash)?.values() ?? []) {
        if (offset + size > bytes.length) continue;
        for (const number of byHash.get(hashWhole(bytes, offset, ranges)) ?? []) if (this.program.canHave(place, this.parts[number]!.links)) found.push(number);
      }
    }
    return found;
  }
}
