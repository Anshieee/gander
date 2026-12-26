import type { Image } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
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
const NAME = /^\S+$/u;
/** Any text can be the name of some records of a table, such as "" or "not found". */
const TEXT = /^[^\p{C}\ufffd]*$/u;

/** Not all the records have a function, so the next one can be some records away. */
function possibleStrides(distance: number): number[] {
  if (distance > MAX_RECORD) return [];
  return Array.from({ length: distance / POINTER_SIZE }, (_, i) => (i + 1) * POINTER_SIZE).filter((stride) => stride > POINTER_SIZE && distance % stride === 0);
}

/** `stride`: the size of a record. `away`: from the function to the name in the same record. */
interface Shape { stride: number; away: number }
interface Row { at: number; name: string; hasFunction: boolean }
/** `functions`: how many records have one. `distinct`: how many names. `starts`: whether the places where something starts say that a record has both the function and the name. 0: there are none, or they do not agree. `agree`: false when two of them say different things, as when parts of several tables look like one. `alone`: the functions next to the table that have no name. */
interface Table { shape: Shape; rows: Row[]; functions: number; distinct: number; starts: 1 | 0 | -1; agree: boolean; alone: number }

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

  constructor(private readonly memory: Memory, private readonly code: Code, private readonly image: Image, private readonly pointers: PointerIndex, private readonly functions: Functions) {}

  /** The record that has a pointer, when the pointer is to its function or to its name. */
  at(pointer: Address): NamedEntry | null {
    if (this.functions.result === null) return null;
    this.known ??= new Finder(this.memory, this.code, this.image, this.pointers.sorted, this.functions).find();
    const at = this.memory.offsetOf(pointer);
    return (at === null ? undefined : this.known.get(at)) ?? null;
  }
}

/** Everything here is a number of `Memory.offsetOf`. */
class Finder {
  /** The pointers in order of their place. */
  private readonly byPlace: References;
  private readonly starts: ReadonlySet<number>;
  /** Where the data symbols are. */
  private readonly symbols: ReadonlySet<number>;
  /** The starts of the sections, in order. A table is in one of them. */
  private readonly sections: readonly number[];
  private readonly texts = new Map<number, string | null>();
  /** By a record and the shape. All the records of a table have the same one, and a table can have a hundred thousand. */
  private readonly tables = new Map<number, Table | null>();
  private readonly sure = new Map<Table, boolean>();

  constructor(private readonly memory: Memory, private readonly code: Code, { symbols, sections }: Image, private readonly sorted: References, private readonly functions: Functions) {
    const swapped = new Uint32Array(sorted.length);
    for (let i = 0; i < sorted.length; i += 2) [swapped[i], swapped[i + 1]] = [sorted[i + 1]!, sorted[i]!];
    this.byPlace = sortReferences([swapped]);
    this.starts = new Set(functions.addresses(0, functions.count).flatMap((address) => memory.offsetOf(address) ?? []));
    this.symbols = new Set(symbols.flatMap(({ kind, address }) => (kind === "data" ? memory.offsetOf(address) ?? [] : [])));
    this.sections = sections.flatMap(({ address }) => (address === null ? [] : memory.offsetOf(address) ?? [])).sort((a, b) => a - b);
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

  /** The table with a pointer to a function. `distances`: how far the next ones are. */
  private tableAt(place: number, distances: readonly number[]): Table | null {
    for (const stride of new Set(distances.flatMap(possibleStrides))) {
      const tables = Array.from(referencesBetween(this.byPlace, place - stride + 1, place + stride), ({ to }) => this.tableOf(place, { stride, away: to - place })).filter((table) => table !== null).filter(({ functions }) => functions >= MIN_ROWS);
      const sure = tables.filter((table) => {
        const known = this.sure.get(table) ?? this.isSure(table);
        this.sure.set(table, known);
        return known;
      });
      if (sure.length > 0) return sure.reduce((best, table) => (table.distinct > best.distinct ? table : best));
      // Two of these records as one could look right.
      if (tables.length > 0) return null;
    }
    return null;
  }

  private tableOf(place: number, shape: Shape): Table | null {
    const { stride, away } = shape;
    if (away % POINTER_SIZE !== 0 || Math.abs(away) >= stride || this.nameAt(place + away) === null) return null;
    const keyOf = (at: number) => (at * MAX_RECORD + stride) * 2 * MAX_RECORD + away + MAX_RECORD;
    const known = this.tables.get(keyOf(place));
    if (known !== undefined) return known;
    const rows = this.rowsOf(place, shape);
    const table = this.readTable(place, shape, rows);
    for (const { at } of rows) this.tables.set(keyOf(at), table);
    return table;
  }

  private readTable(place: number, shape: Shape, rows: Row[]): Table | null {
    const { stride, away } = shape;
    const named = rows.filter(({ hasFunction }) => hasFunction);
    const distinct = new Set(named.flatMap(({ name }) => (NAME.test(name) ? name : []))).size;
    if (named.length < MIN_ROWS - 1 || distinct < named.length * MIN_DISTINCT) return null;
    const [first, last] = [rows[0]!.at, rows.at(-1)!.at];
    const alone = [first - stride, last + stride].filter((at) => {
      if (this.sectionOf(at) !== this.sectionOf(place) || !this.starts.has(this.targetOf(at) ?? -1)) return false;
      // It belongs to another table when something starts between them.
      const [start, end] = at < first ? [at + 1, Math.min(first, first + away) + 1] : [Math.max(last, last + away) + 1, at + 1];
      return this.startsBetween(start, end).size === 0;
    }).length;
    const votes = rows.flatMap(({ at }) => Array.from(this.startsBetween(at - stride + 1, at + 1, at), (start) => start <= at + away && at + away < start + stride));
    const agree = new Set(votes).size < 2;
    const starts = votes.length === 0 || !agree ? 0 : votes[0] ? 1 : -1;
    return { shape, rows, functions: named.length, distinct, starts, agree, alone };
  }

  /**
   * Whether the names are not those of the records next to them. Each function also has a name in the record before or after, so the
   * table with those names must be worse, and it can have one less. The code that uses a table says where it starts.
   */
  private isSure({ shape: { stride, away }, rows, starts, agree, alone }: Table): boolean {
    if (!agree) return false;
    const { at } = rows[0]!;
    const others = [away - stride, away + stride].flatMap((other) => [at - stride, at, at + stride].map((from) => this.tableOf(from, { stride, away: other }))).filter((table) => table !== null);
    if (others.length === 0) return starts > 0;
    return others.every((other) => {
      const [byStart, byAlone] = [starts - other.starts, other.alone - alone];
      return byStart >= 0 && byAlone >= 0 && byStart + byAlone > 0;
    });
  }

  /** The records before and after one, while they have a name, and a function or nothing in the place of it. */
  private rowsOf(place: number, { stride, away }: Shape): Row[] {
    const section = this.sectionOf(place);
    const read = (at: number): Row | null => {
      const name = this.nameAt(at + away);
      const target = this.targetOf(at);
      if (name === null || (target !== null && !this.starts.has(target))) return null;
      if (this.sectionOf(at) !== section || this.sectionOf(at + away) !== section) return null;
      return { at, name, hasFunction: target !== null };
    };
    const rows: Row[] = [];
    for (let at = place, row = read(at); row !== null; row = read(at -= stride)) rows.push(row);
    rows.reverse();
    for (let at = place + stride, row = rows.length > 0 ? read(at) : null; row !== null; row = read(at += stride)) rows.push(row);
    return rows;
  }

  /**
   * Where something starts: the places with a symbol, and those whose address a pointer or the code has. Code that only reads a place can read
   * the middle of a record. `inside`: a place in a record whose address the code can have too, to walk over the functions of a table.
   */
  private startsBetween(start: number, end: number, inside: number | null = null): Set<number> {
    const found = new Set(Array.from(referencesBetween(this.sorted, start, end), ({ to }) => to));
    for (const { from, to } of this.functions.referencesTo(start, end)) if (to !== inside && this.code.block(from)[0]!.operation.kind === "address") found.add(to);
    for (let at = start; at < end; at++) if (this.symbols.has(at)) found.add(at);
    return found;
  }

  /** The number of the section, or of the one before the place. */
  private sectionOf(place: number): number {
    return this.sections.findLastIndex((start) => start <= place);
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
    const text = end < 0 ? null : new TextDecoder().decode(bytes.subarray(0, end));
    return text !== null && TEXT.test(text) ? text : null;
  }
}
