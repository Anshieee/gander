import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { Matches } from "./matchVersions.ts";
import { type Instruction, pairLines } from "./pairLines.ts";
import { Targets } from "./targets.ts";

/** `both`: the row is the one of the new version. A block that is the same in another place is there twice: `leaves` at the old place and `comes` at the new one, and `other` is where it is in the other version. */
export type DiffLine = { in: "old" | "new" | "both"; row: Instruction } | { in: "leaves" | "comes"; row: Instruction; other: Address };

/** `slots`: the places of the stack that only moved, as distances from the return address. */
export interface FunctionDiff { lines: DiffLine[]; slots: readonly { from: number; to: number }[] }

/** How the lines of a function changed. It leaves out what only moved: the addresses, and the places of the stack that moved in all the function. */
export function diffFunction(old: OpenImage, next: OpenImage, matches: Matches, from: Address, to: Address): FunctionDiff {
  const { before, after, places, inMovedBlock, changed, slots } = pairLines(old, next, new Targets(old, next, matches), from, to, matches.old.get(from)!, matches.next.get(to)!);
  const comes = new Map([...inMovedBlock].filter((index) => !changed.has(index)).map((index) => [places[index]!, before[index]!.address]));
  const lines: DiffLine[] = [];
  let done = 0;
  const addNew = (end: number) => {
    for (; done < end; done++) {
      const [row, other] = [after[done]!, comes.get(done)];
      lines.push(other === undefined ? { in: "new", row } : { in: "comes", row, other });
    }
  };
  before.forEach((row, index) => {
    const place = places[index]!;
    if (inMovedBlock.has(index) || place < 0) {
      lines.push(comes.has(place) ? { in: "leaves", row, other: after[place]!.address } : { in: "old", row });
      return;
    }
    addNew(place);
    if (changed.has(index)) {
      lines.push({ in: "old", row });
      addNew(place + 1);
    } else lines.push({ in: "both", row: after[done++]! });
  });
  addNew(after.length);
  return { lines, slots: [...slots].flatMap(([from, to]) => (from === to ? [] : [{ from, to }])) };
}
