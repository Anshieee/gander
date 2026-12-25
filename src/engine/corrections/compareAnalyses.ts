import type { Address } from "../../shared/index.ts";
import type { WalkResult } from "../discovery/result.ts";
import { SortedPositions } from "../discovery/sorted.ts";
import type { OpenImage } from "../openImage.ts";

/** What another analysis of the same file finds, by the start of each function. `changed`: it has other code, or now it returns or not. */
export interface AnalysisChanges { changed: readonly Address[]; added: readonly Address[]; gone: readonly Address[] }

/** Both analyses must have ended. */
export function compareAnalyses(before: OpenImage, after: OpenImage): AnalysisChanges {
  const old = describeAll(before.functions.result!), now = describeAll(after.functions.result!);
  const addresses = (positions: Iterable<number>) => Array.from(positions, (position) => after.code.addressOf(position));
  return {
    changed: addresses([...now].filter(([start, text]) => old.has(start) && old.get(start) !== text).map(([start]) => start)),
    added: addresses([...now.keys()].filter((start) => !old.has(start))),
    gone: addresses([...old.keys()].filter((start) => !now.has(start))),
  };
}

/** The code of each function, by its start. A large program has a million functions, so nothing is walked again. */
function describeAll({ starts, moved, ranges, endless }: WalkResult): Map<number, string> {
  const owners = new Map(Array.from({ length: moved.length / 2 }, (_, i) => [moved[2 * i]!, moved[2 * i + 1]!]));
  const neverReturns = new Set(endless);
  const texts = new Map(Iterator.from(starts).filter((start) => !owners.has(start)).map((start) => [start, neverReturns.has(start) ? "never" : ""]));
  const sorted = SortedPositions.of(starts);
  for (let i = 0; i < ranges.length; i += 2) {
    const piece = sorted.atOrBefore(ranges[i]!)!;
    const start = owners.get(piece) ?? piece;
    texts.set(start, `${texts.get(start)} ${ranges[i]}-${ranges[i + 1]}`);
  }
  return texts;
}
