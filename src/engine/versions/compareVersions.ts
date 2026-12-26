import { type Address, address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { readString } from "../listing/reference.ts";
import { findStrings } from "../search/strings.ts";
import { alignCode } from "./alignCode.ts";
import type { CodeShape, OuterReference } from "./codeShape.ts";
import type { Matches } from "./matchVersions.ts";

/** Something that is not the same in two versions of a file. `same`: how many instructions are, of the `count` of the old one. `isSure`: the two are the same function. `offset`: the first byte that changed. */
export type VersionChange =
  | { kind: "function"; from: Address; to: Address; same: number; count: number; isSure: boolean }
  | { kind: "data"; from: Address; to: Address; offset: number; before: Uint8Array; after: Uint8Array }
  | { kind: "function"; from: Address; to: null }
  | { kind: "function"; from: null; to: Address }
  | { kind: "string"; from: Address; to: null; text: string }
  | { kind: "string"; from: null; to: Address; text: string };

/** What changed: first the functions, and then the data and the strings. What only moved is the same. */
export function compareVersions(old: OpenImage, next: OpenImage, matches: Matches): VersionChange[] {
  const changed = [...matches.functions].flatMap(([from, { to, why }]): VersionChange[] => {
    const [one, other] = [matches.old.get(from)!, matches.next.get(to)!];
    const moved = new Set(movedReferences(old, next, matches, one, other).map(({ index }) => index));
    if (one.key === other.key && moved.size === 0) return [];
    const same = alignCode(one, other).reduce((sum, place, index) => (place >= 0 && !moved.has(index) ? sum + 1 : sum), 0);
    return [{ kind: "function", from, to, same, count: one.positions.length, isSure: why !== "alike" }];
  });
  const taken = new Set([...matches.functions.values()].map(({ to }) => to));
  const [gone, added] = withoutEqual([...matches.old].filter(([at]) => !matches.functions.has(at)), [...matches.next].filter(([at]) => !taken.has(at)), ([, { key }]) => key);
  const [goneTexts, addedTexts] = withoutEqual(findStrings(old, ""), findStrings(next, ""), ({ text }) => text);
  return [
    ...changed.sort((a, b) => (a.from! < b.from! ? -1 : 1)),
    ...gone.map(([from]): VersionChange => ({ kind: "function", from, to: null })),
    ...added.map(([to]): VersionChange => ({ kind: "function", from: null, to })),
    ...changedData(old, next, matches),
    ...goneTexts.map(({ address, text }): VersionChange => ({ kind: "string", from: address, to: null, text })),
    ...addedTexts.map(({ address, text }): VersionChange => ({ kind: "string", from: null, to: address, text })),
  ];
}

/** Where the same instruction of two versions of a function uses another function or other data. */
export function movedReferences(old: OpenImage, next: OpenImage, { functions, data }: Matches, one: CodeShape, other: CodeShape): OuterReference[] {
  const places = alignCode(one, other);
  const used = new Map(other.references.map(({ index, to }) => [index, to]));
  return one.references.filter(({ index, to }) => {
    const now = used.get(places[index]!);
    if (now === undefined) return false;
    const expected = functions.get(old.functions.realStart(to))?.to ?? data.get(to);
    return expected !== undefined && expected !== next.functions.realStart(now);
  });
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

/** The data that the same code uses and that starts with other values. */
function changedData(old: OpenImage, next: OpenImage, { data, old: oldShapes, next: nextShapes }: Matches): VersionChange[] {
  const [oldData, nextData] = [new PlainData(old, oldShapes.values()), new PlainData(next, nextShapes.values())];
  return [...data].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([from, to]): VersionChange[] => {
    const size = Math.min(oldData.sizeAt(from), nextData.sizeAt(to));
    for (let offset = 0; offset < size; offset += WORD) {
      const [before, after] = [oldData.word(from, offset), nextData.word(to, offset)];
      if (before === null || after === null || Buffer.from(before).equals(after)) continue;
      return [{ kind: "data", from, to, offset, before, after }];
    }
    return [];
  });
}

const WORD = 4;
const POINTER = 8n;

/** The data that has values in the file. Pointers are not values, because they change when the linker moves things. */
class PlainData {
  /** Where something ends: at the start of the next one that the code uses, or of its section. */
  private readonly ends: readonly Address[];
  private readonly tables: ReadonlySet<Address>;

  constructor(private readonly open: OpenImage, shapes: Iterable<CodeShape>) {
    const tables = [...open.functions].flatMap((entry) => (entry.kind === "code" ? entry.switches.flatMap(({ table }) => table ?? []) : []));
    this.tables = new Set(tables);
    const sections = open.image.sections.flatMap(({ address: start, size }) => (start === null ? [] : [start, address(start + size)]));
    this.ends = [...new Set([...tables, ...sections, ...Array.from(shapes, ({ references }) => references.map(({ to }) => to)).flat()])].sort((a, b) => (a < b ? -1 : 1));
  }

  /** 0: it is a string, which the code that uses it already has, or a table of the compiler or of the file. */
  sizeAt(at: Address): number {
    const { memory, code, functions, names } = this.open;
    if (!code.isData(at) || memory.isFileTable(at) || this.tables.has(at) || functions.importInSlot(at) || readString(this.open, at, 2) !== null) return 0;
    const known = names.sizeAt(at);
    if (known !== null) return memory.read(at, known).length;
    let [low, high] = [0, this.ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.ends[middle]! <= at) low = middle + 1;
      else high = middle;
    }
    return low === this.ends.length ? 0 : memory.read(at, Number(this.ends[low]! - at)).length;
  }

  /** null: it is a part of a pointer, or the distance to some code, as in the table of a switch. */
  word(start: Address, offset: number): Uint8Array | null {
    const { memory, code } = this.open;
    const at = start + BigInt(offset);
    const pointer = address(at - (at % POINTER));
    const to = memory.fixedAddress ? memory.readPointer(pointer) : null;
    const distance = memory.readInt32(address(at));
    if (distance !== null && !code.isData(address(BigInt.asUintN(64, start + BigInt(distance))))) return null;
    return memory.hasPointer(pointer) || (to !== null && memory.mappingOf(to) !== null) ? null : memory.read(address(at), WORD);
  }
}
