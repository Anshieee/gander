import type { Address } from "../../shared/index.ts";
import { Alike } from "./alike.ts";
import type { CodeShape } from "./codeShape.ts";
import type { Matches } from "./matchVersions.ts";

/** How much two functions must have in common. In glibc, OpenSSL, libxml2 and libtiff with their updates, no pair with a name in both was wrong. */
const MIN_ALIKE = 0.25;
/** The next best one must have less than this part of it. */
const MAX_SECOND = 0.5;
/** Short functions are like many others. */
const MIN_CODE = 8;

/**
 * Also pairs the functions that are probably the same: each one is by far the most similar to the other. That is good to show what
 * changed. It is not enough to move the names of the user, so `matchVersions` does not have them.
 */
export function pairAlike(matches: Matches): Matches {
  const functions = new Map(matches.functions);
  const taken = new Set([...functions.values()].map(({ to }) => to));
  const isLong = ([, { positions }]: readonly [Address, CodeShape]) => positions.length >= MIN_CODE;
  const [oldFree, nextFree] = [[...matches.old].filter(([at]) => !functions.has(at)).filter(isLong), [...matches.next].filter(([at]) => !taken.has(at)).filter(isLong)];
  const [oldAlike, nextAlike] = [new Alike(oldFree), new Alike(nextFree)];
  for (const [from, shape] of oldFree) {
    const to = bestOf(nextAlike.to(shape));
    if (to !== null && bestOf(oldAlike.to(matches.next.get(to)!)) === from) functions.set(from, { to, why: "alike" });
  }
  return { ...matches, functions };
}

function bestOf(found: ReadonlyMap<Address, number>): Address | null {
  const [first, second] = [...found].sort(([, a], [, b]) => b - a);
  return first && first[1] >= MIN_ALIKE && (second?.[1] ?? 0) <= first[1] * MAX_SECOND ? first[0] : null;
}
