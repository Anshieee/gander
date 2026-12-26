import type { Address } from "../../shared/index.ts";
import { createListing, type ListingRow } from "../listing/listing.ts";
import type { OpenImage } from "../openImage.ts";
import { alignCode } from "./alignCode.ts";
import { movedReferences } from "./compareVersions.ts";
import type { Matches } from "./matchVersions.ts";

type Instruction = Extract<ListingRow, { kind: "instruction" }>;

/** `both`: the row is the one of the new version. */
export interface DiffLine { in: "old" | "new" | "both"; row: Instruction }

/** `slots`: the places of the stack that only moved, as distances from the return address. */
export interface FunctionDiff { lines: DiffLine[]; slots: readonly { from: number; to: number }[] }

/** How the lines of a function changed. It leaves out what only moved: the addresses, and the places of the stack that moved in all the function. */
export function diffFunction(old: OpenImage, next: OpenImage, matches: Matches, from: Address, to: Address): FunctionDiff {
  const [one, other] = [matches.old.get(from)!, matches.next.get(to)!];
  const [before, after] = [instructionsOf(old, from), instructionsOf(next, to)];
  const places = alignCode(one, other);
  fillGaps(places, before, after, one.hashes, other.hashes);
  const moved = new Set(movedReferences(old, next, matches, one, other).map(({ index }) => index));
  const slots = movedSlots(places, before, after);
  const [oldIndexes, nextIndexes] = [indexesOf(before), indexesOf(after)];
  /** The jump goes to the place that is the same in the other version. When that place is new or gone, its own lines say it. */
  const goesToTheSame = (index: number) => {
    const [target, now] = [oldIndexes.get(before[index]!.target!), nextIndexes.get(after[places[index]!]!.target!)];
    return target === undefined || now === undefined || places[target]! < 0 || places[target] === now;
  };
  const lines: DiffLine[] = [];
  let done = 0;
  const addNew = (end: number) => { while (done < end) lines.push({ in: "new", row: after[done++]! }); };
  before.forEach((row, index) => {
    const place = places[index]!;
    if (place >= 0 && !moved.has(index) && goesToTheSame(index) && isSameSlot(slots, row, after[place]!, one.hashes[index] === other.hashes[place])) {
      addNew(place);
      lines.push({ in: "both", row: after[done++]! });
    } else {
      if (place >= 0) addNew(place);
      lines.push({ in: "old", row });
      if (place >= 0) addNew(place + 1);
    }
  });
  addNew(after.length);
  return { lines, slots: [...slots].flatMap(([from, to]) => (from === to ? [] : [{ from, to }])) };
}

const instructionsOf = (open: OpenImage, at: Address) => createListing(open, open.functions.at(at)!).filter((row) => row.kind === "instruction");

const indexesOf = (rows: readonly Instruction[]) => new Map(rows.map(({ address }, index) => [address, index]));

const STACK = /\[(rsp|rbp)(?: ([+-]) (0x[0-9a-f]+|\d+))?\]/;

/** The place of the stack that an instruction uses, as a distance from the return address. */
function slotOf({ text: { operands }, depth, meaning }: Instruction): number | null {
  const [, base, sign, distance = "0"] = STACK.exec(operands) ?? [];
  if (base === undefined) return null;
  if (base === "rsp") return depth === null ? null : (sign === "-" ? -1 : 1) * Number(distance) - depth;
  const [, name] = /^&?var_([0-9a-f]+)/.exec(meaning?.operand ?? "") ?? []; // rbp can also be any other pointer
  return name === undefined ? null : -parseInt(name, 16);
}

const looseText = (row: Instruction) => (slotOf(row) === null ? null : `${row.text.mnemonic} ${row.text.operands.replace(STACK, "[stack]")}`);

/** The places of the stack that are always the same other place in the new version. */
function movedSlots(places: Int32Array, before: readonly Instruction[], after: readonly Instruction[]): ReadonlyMap<number, number> {
  const [to, from] = [new Map<number, Set<number>>(), new Map<number, Set<number>>()];
  places.forEach((place, index) => {
    const [a, b] = place < 0 ? [null, null] : [slotOf(before[index]!), slotOf(after[place]!)];
    if (a === null || b === null) return;
    to.set(a, (to.get(a) ?? new Set()).add(b));
    from.set(b, (from.get(b) ?? new Set()).add(a));
  });
  return new Map([...to].flatMap(([slot, [now, ...others]]) => (others.length === 0 && from.get(now!)!.size === 1 ? [[slot, now!]] : [])));
}

function isSameSlot(slots: ReadonlyMap<number, number>, before: Instruction, after: Instruction, isEqual: boolean): boolean {
  const slot = slotOf(before);
  return isEqual || (slot !== null && slots.get(slot) === slotOf(after));
}

/** More steps than this take too long, and the lines are then all old or all new. */
const MAX_STEPS = 4_000_000;

/** Pairs the lines between those that `alignCode` found, which only sees runs of equal ones. */
function fillGaps(places: Int32Array, before: readonly Instruction[], after: readonly Instruction[], oldHashes: Uint32Array, nextHashes: Uint32Array): void {
  let [start, startNext] = [0, 0];
  for (let end = 0; end <= places.length; end++) {
    const endNext = end === places.length ? after.length : places[end]!;
    if (endNext < 0) continue;
    pairLines(places, start, end, startNext, endNext, before, after, oldHashes, nextHashes);
    [start, startNext] = [end + 1, endNext + 1];
  }
}

/** The longest list of pairs in order. An equal line is better than one that only has another place of the stack. */
function pairLines(places: Int32Array, start: number, end: number, startNext: number, endNext: number, before: readonly Instruction[], after: readonly Instruction[], oldHashes: Uint32Array, nextHashes: Uint32Array): void {
  const [height, width] = [end - start, endNext - startNext];
  if (height === 0 || width === 0 || height * width > MAX_STEPS) return;
  const [oldTexts, nextTexts] = [before.slice(start, end).map(looseText), after.slice(startNext, endNext).map(looseText)];
  const worth = (i: number, j: number) => (oldHashes[start + i] === nextHashes[startNext + j] ? 3 : oldTexts[i] !== null && oldTexts[i] === nextTexts[j] ? 2 : 0);
  const row = width + 1;
  const best = new Int32Array((height + 1) * row);
  for (let i = height - 1; i >= 0; i--) for (let j = width - 1; j >= 0; j--) {
    const pair = worth(i, j);
    best[i * row + j] = Math.max(best[(i + 1) * row + j]!, best[i * row + j + 1]!, pair > 0 ? pair + best[(i + 1) * row + j + 1]! : 0);
  }
  for (let i = 0, j = 0; i < height && j < width;) {
    const [here, pair] = [best[i * row + j]!, worth(i, j)];
    if (pair > 0 && here === pair + best[(i + 1) * row + j + 1]!) places[start + i++] = startNext + j++;
    else if (here === best[(i + 1) * row + j]) i++;
    else j++;
  }
}
