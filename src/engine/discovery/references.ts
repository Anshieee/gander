/**
 * What code uses, two numbers for each: the position of the instruction, and what it uses as
 * `Memory.offsetOf` counts. A large program has millions, so they are not objects. In this order, the
 * two numbers are one integer of 64 bits that sorts by what is used.
 */
export type References = Uint32Array<ArrayBuffer>;

export interface Reference { from: number; to: number }

export const NO_REFERENCES: References = new Uint32Array();

/** Puts together the references of all functions, in order of what they use and without repeats. */
export function sortReferences(parts: Iterable<References>): References {
  const all = [...parts];
  const joined = new Uint32Array(all.reduce((sum, { length }) => sum + length, 0));
  let size = 0;
  for (const part of all) {
    joined.set(part, size);
    size += part.length;
  }
  new BigUint64Array(joined.buffer).sort();
  let kept = 0;
  for (let i = 0; i < joined.length; i += 2) {
    if (kept > 0 && joined[i] === joined[kept - 2] && joined[i + 1] === joined[kept - 1]) continue;
    joined[kept] = joined[i]!;
    joined[kept + 1] = joined[i + 1]!;
    kept += 2;
  }
  return joined.slice(0, kept);
}

/** The references to a range, out of sorted ones. */
export function* referencesBetween(sorted: References, start: number, end: number): Generator<Reference, void> {
  let low = 0;
  let high = sorted.length / 2;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[2 * middle + 1]! < start) low = middle + 1;
    else high = middle;
  }
  for (let i = 2 * low; i < sorted.length && sorted[i + 1]! < end; i += 2) yield { from: sorted[i]!, to: sorted[i + 1]! };
}

/** The references to a range, out of ones in any order. */
export function* referencesIn(references: References, start: number, end: number): Generator<Reference, void> {
  for (let i = 0; i < references.length; i += 2) {
    const to = references[i + 1]!;
    if (to >= start && to < end) yield { from: references[i]!, to };
  }
}
