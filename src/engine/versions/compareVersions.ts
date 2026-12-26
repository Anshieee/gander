import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { findStrings } from "../search/strings.ts";
import { alignCode } from "./alignCode.ts";
import { changedData, type DataChange } from "./changedData.ts";
import type { Matches } from "./matchVersions.ts";
import { pairLines } from "./pairLines.ts";
import { Targets } from "./targets.ts";

/** Something that is not the same in two versions of a file. `same`: how many instructions are, of the `count` of the old one, and `added` are new. `isSure`: the two are the same function. */
export type VersionChange =
  | { kind: "function"; from: Address; to: Address; same: number; count: number; added: number; isSure: boolean }
  | DataChange
  | { kind: "function"; from: Address; to: null }
  | { kind: "function"; from: null; to: Address }
  | { kind: "string"; from: Address; to: null; text: string }
  | { kind: "string"; from: null; to: Address; text: string };

/** What changed: first the functions, and then the data and the strings. What only moved is the same. */
export function compareVersions(old: OpenImage, next: OpenImage, matches: Matches): VersionChange[] {
  const targets = new Targets(old, next, matches);
  const changed = [...matches.functions].flatMap(([from, { to, why }]): VersionChange[] => {
    const [one, other] = [matches.old.get(from)!, matches.next.get(to)!];
    if (one.key === other.key && targets.moved(one, other, alignCode(one, other)).length === 0) return [];
    const { places, changed, inMovedBlock, slots } = pairLines(old, next, targets, from, to, one, other);
    const same = places.reduce((sum, place, index) => (place >= 0 && !changed.has(index) ? sum + 1 : sum), 0);
    const [count, added] = [places.length, other.positions.length - same];
    const isSame = same === count && added === 0 && inMovedBlock.size === 0 && [...slots].every(([slot, now]) => slot === now);
    return isSame ? [] : [{ kind: "function", from, to, same, count, added, isSure: why !== "alike" }];
  });
  const taken = new Set([...matches.functions.values()].map(({ to }) => to));
  const [gone, added] = withoutEqual([...matches.old].filter(([at]) => !matches.functions.has(at)), [...matches.next].filter(([at]) => !taken.has(at)), ([, { key }]) => key);
  const [goneTexts, addedTexts] = withoutEqual(findStrings(old, ""), findStrings(next, ""), ({ text }) => text);
  return [
    ...changed.sort((a, b) => (a.from! < b.from! ? -1 : 1)),
    ...gone.map(([from]): VersionChange => ({ kind: "function", from, to: null })),
    ...added.map(([to]): VersionChange => ({ kind: "function", from: null, to })),
    ...changedData(old, next, matches, targets),
    ...goneTexts.map(({ address, text }): VersionChange => ({ kind: "string", from: address, to: null, text })),
    ...addedTexts.map(({ address, text }): VersionChange => ({ kind: "string", from: null, to: address, text })),
  ];
}

/** What only one of the two has. Of several with the same key, it cannot say which ones, so it gives the last ones. */
function withoutEqual<T>(one: readonly T[], other: readonly T[], keyOf: (each: T) => string): [T[], T[]] {
  const without = (all: readonly T[], those: readonly T[]) => {
    const left = new Map<string, number>();
    for (const each of those) left.set(keyOf(each), (left.get(keyOf(each)) ?? 0) + 1);
    return all.filter((each) => {
      const count = left.get(keyOf(each)) ?? 0;
      left.set(keyOf(each), count - 1);
      return count <= 0;
    });
  };
  return [without(one, other), without(other, one)];
}
