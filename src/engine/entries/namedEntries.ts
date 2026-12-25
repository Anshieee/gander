import type { Address } from "../../shared/index.ts";
import type { Functions } from "../discovery/functions.ts";
import { type References, referencesBetween, sortReferences } from "../discovery/references.ts";
import type { Memory } from "../memory.ts";
import type { PointerIndex } from "../uses/pointerIndex.ts";

const POINTER_SIZE = 8;
/** The largest record. The ones of the commands of Redis have 480 bytes. */
const MAX_RECORD = 1024;
/** How many of the next functions can be the one of the next record, because a record can have several. */
const MAX_FUNCTIONS = 8;
/** Fewer functions with a name in a row happen by chance. */
const MIN_ROWS = 4;
/** A version or a group is the same in many records, and a name is not. */
const MIN_DISTINCT = 0.8;
const MAX_NAME = 64;
const NAME = /^(?=.*\p{L})\S+$/u;

/** `stride`: the size of a record. `away`: from the function to the name in the same record. */
interface Shape { stride: number; away: number }
interface Row { at: number; name: string; hasFunction: boolean }

/** `function`: the first one, when the record has several and this is the pointer to the name. */
export interface NamedEntry { name: string; function: Address; pointsTo: "function" | "name" }

/**
 * The tables of records with a name and a function, such as the commands of a server:
 *
 *     { "echo", "Returns the given string.", ..., sub_414650 }
 *     { "ping", "Returns the server's liveliness response.", ..., sub_414560 }
 *
 * There are none until `Functions.discover` ends.
 */
export class NamedEntries {
  private known: ReadonlyMap<number, NamedEntry> | null = null;

  constructor(private readonly memory: Memory, private readonly pointers: PointerIndex, private readonly functions: Functions) {}

  /** The record that has a pointer, when the pointer is to its function or to its name. */
  at(pointer: Address): NamedEntry | null {
    if (this.functions.result === null) return null;
    this.known ??= new Finder(this.memory, this.pointers.sorted, this.functions).find();
    const at = this.memory.offsetOf(pointer);
    return (at === null ? undefined : this.known.get(at)) ?? null;
  }
}

/** Everything here is a number of `Memory.offsetOf`. */
class Finder {
  /** The pointers in order of their place. */
  private readonly byPlace: References;
  private readonly starts: ReadonlySet<number>;
  private readonly texts = new Map<number, string | null>();

  constructor(private readonly memory: Memory, sorted: References, functions: Functions) {
    const swapped = new Uint32Array(sorted.length);
    for (let i = 0; i < sorted.length; i += 2) [swapped[i], swapped[i + 1]] = [sorted[i + 1]!, sorted[i]!];
    this.byPlace = sortReferences([swapped]);
    this.starts = new Set(functions.addresses(0, functions.count).flatMap((address) => memory.offsetOf(address) ?? []));
  }

  find(): Map<number, NamedEntry> {
    const entries = new Map<number, NamedEntry>();
    const places: number[] = [];
    for (let i = 0; i < this.byPlace.length; i += 2) if (this.starts.has(this.byPlace[i]!)) places.push(this.byPlace[i + 1]!);
    for (const [i, place] of places.entries()) {
      if (entries.has(place)) continue;
      const found = this.tableAt(place, places.slice(i + 1, i + 1 + MAX_FUNCTIONS).map((next) => next - place));
      if (found === null) continue;
      for (const { at, name, hasFunction } of found.rows) {
        if (!hasFunction) continue;
        const entry = { name, function: this.memory.addressOf(this.targetOf(at)!) };
        entries.set(at, { ...entry, pointsTo: "function" });
        const pointer = at + found.shape.away;
        if (!entries.has(pointer)) entries.set(pointer, { ...entry, pointsTo: "name" });
      }
    }
    return entries;
  }

  /** The table with a pointer to a function. `strides`: how far the next ones are. */
  private tableAt(place: number, strides: readonly number[]): { shape: Shape; rows: Row[] } | null {
    for (const stride of strides) {
      if (stride > MAX_RECORD) return null;
      if (stride <= POINTER_SIZE) continue;
      let best: { shape: Shape; rows: Row[]; distinct: number } | null = null;
      for (const { to: at } of referencesBetween(this.byPlace, place - stride + 1, place + stride)) {
        const shape = { stride, away: at - place };
        if (shape.away % POINTER_SIZE !== 0 || this.nameAt(at) === null) continue;
        const rows = this.rowsOf(place, shape);
        const named = rows.filter(({ hasFunction }) => hasFunction);
        const distinct = new Set(named.map(({ name }) => name)).size;
        if (named.length < MIN_ROWS || distinct < named.length * MIN_DISTINCT || this.isShifted(rows, stride)) continue;
        if (best === null || distinct > best.distinct) best = { shape, rows, distinct };
      }
      if (best !== null) return best;
    }
    return null;
  }

  /** The records before and after one, while they have a name, and a function or nothing in the place of it. */
  private rowsOf(place: number, { stride, away }: Shape): Row[] {
    const read = (at: number): Row | null => {
      const name = this.nameAt(at + away);
      const target = this.targetOf(at);
      if (name === null || (target !== null && !this.starts.has(target))) return null;
      return { at, name, hasFunction: target !== null };
    };
    const rows: Row[] = [];
    for (let at = place, row = read(at); row !== null; row = read(at -= stride)) rows.unshift(row);
    for (let at = place + stride, row = read(at); row !== null; row = read(at += stride)) rows.push(row);
    return rows;
  }

  /** The names are those of the records next to them: then the function at one end of the table has none. */
  private isShifted(rows: readonly Row[], stride: number): boolean {
    return [rows[0]!.at - stride, rows.at(-1)!.at + stride].some((at) => {
      const target = this.targetOf(at);
      return target !== null && this.starts.has(target);
    });
  }

  /** What the pointer at a place points to. */
  private targetOf(place: number): number | null {
    for (const { from } of referencesBetween(this.byPlace, place, place + 1)) return from;
    return null;
  }

  private nameAt(place: number): string | null {
    const target = this.targetOf(place);
    if (target === null) return null;
    let text = this.texts.get(target);
    if (text === undefined) this.texts.set(target, (text = this.readName(target)));
    return text;
  }

  private readName(target: number): string | null {
    const bytes = this.memory.read(this.memory.addressOf(target), MAX_NAME + 1);
    const end = bytes.indexOf(0);
    if (end < 1) return null;
    const text = new TextDecoder().decode(bytes.subarray(0, end));
    return NAME.test(text) && !/[\p{C}\ufffd]/u.test(text) ? text : null;
  }
}
