import { type CodeShape, RUN } from "./codeShape.ts";

/** For each instruction of a function, the one that is the same in another version of it. -1: there is none. It starts from the runs that each one has only once. */
export function alignCode(one: CodeShape, other: CodeShape): Int32Array {
  const [a, b] = [one.hashes, other.hashes];
  if (one.key === other.key) return Int32Array.from(a, (_, i) => i);
  const places = new Int32Array(a.length).fill(-1);
  const [first, second] = [uniqueRuns(a), uniqueRuns(b)];
  const pairs = [...first].flatMap(([run, i]) => {
    const j = second.get(run) ?? -1;
    return i >= 0 && j >= 0 ? [[i, j] as const] : [];
  });
  const anchors = longestInOrder(pairs);
  let end = 0; // of the last run in `b`
  anchors.forEach(([i, j], at) => {
    if (places[i]! >= 0) return; // the run before got here
    for (let back = 1; i - back >= 0 && j - back >= end && places[i - back]! < 0 && a[i - back] === b[j - back]; back++) places[i - back] = j - back;
    const [nextI, nextJ] = anchors.slice(at + 1).find(([i2, j2]) => j2 - i2 !== j - i) ?? [a.length, b.length];
    let next = 0;
    for (; i + next < nextI && j + next < nextJ && a[i + next] === b[j + next]; next++) places[i + next] = j + next;
    end = j + next;
  });
  return places;
}

/** The start of each run. -1: it is there more than once. */
function uniqueRuns(hashes: Uint32Array): Map<string, number> {
  const found = new Map<string, number>();
  for (let i = 0; i + RUN <= hashes.length; i++) {
    const run = hashes.subarray(i, i + RUN).join();
    found.set(run, found.has(run) ? -1 : i);
  }
  return found;
}

/** The longest list of pairs that is in order in both functions. They come in the order of the first one. */
function longestInOrder(pairs: readonly (readonly [number, number])[]): (readonly [number, number])[] {
  const ends: number[] = []; // the pair with the lowest second number that ends a list of each length
  const before = new Int32Array(pairs.length);
  pairs.forEach(([, j], at) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (pairs[ends[middle]!]![1] < j) low = middle + 1;
      else high = middle;
    }
    before[at] = ends[low - 1] ?? -1;
    ends[low] = at;
  });
  const result: (readonly [number, number])[] = [];
  for (let at = ends.at(-1) ?? -1; at >= 0; at = before[at]!) result.push(pairs[at]!);
  return result.reverse();
}
