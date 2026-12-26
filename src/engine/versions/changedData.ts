import { type Address, address } from "../../shared/index.ts";
import { readString } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import type { CodeShape } from "./codeShape.ts";
import type { Matches } from "./matchVersions.ts";
import type { Targets } from "./targets.ts";

/** Data that starts with other values. `offset`: where the first one is. An address: it was a pointer. No bytes: the data is not so long. */
export interface DataChange { kind: "data"; from: Address; to: Address; offset: number; before: Uint8Array | Address; after: Uint8Array | Address }

const WORD = 4;
const POINTER = 8;

/** The data that the same code uses and that starts with other values. */
export function changedData(old: OpenImage, next: OpenImage, { data, old: oldShapes, next: nextShapes }: Matches, targets: Targets): DataChange[] {
  const [oldData, nextData] = [new PlainData(old, oldShapes.values()), new PlainData(next, nextShapes.values())];
  return [...data].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([from, to]): DataChange[] => {
    const [one, other] = [oldData.sizeAt(from), nextData.sizeAt(to)];
    const size = Math.min(one.size, other.size);
    for (let offset = 0; offset < size; offset += WORD) {
      const [before, after] = [oldData.at(from, offset, size), nextData.at(to, offset, size)];
      const isSame = before instanceof Uint8Array && after instanceof Uint8Array ? Buffer.from(before).equals(after) : typeof before !== "bigint" || typeof after !== "bigint" || !targets.isOther(before, after);
      if (!isSame) return [{ kind: "data", from, to, offset, before: before!, after: after! }];
    }
    if (!one.isKnown || !other.isKnown || one.size === other.size) return [];
    const rest = (open: OpenImage, start: Address, end: number) => open.memory.read(address(start + BigInt(size)), Math.min(WORD, end - size));
    return [{ kind: "data", from, to, offset: size, before: rest(old, from, one.size), after: rest(next, to, other.size) }];
  });
}

/** The data that has values in the file. */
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

  /** 0: the code that uses it already has it, as the text of a string and the cases of a switch, or it is a table of the file. `isKnown`: the file says the size. */
  sizeAt(at: Address): { size: number; isKnown: boolean } {
    const { memory, code, functions, names } = this.open;
    if (!code.isData(at) || memory.isFileTable(at) || this.tables.has(at) || functions.importInSlot(at) || readString(this.open, at, 4) !== null) return { size: 0, isKnown: false };
    const known = names.sizeAt(at);
    if (known !== null) return { size: memory.read(at, known).length, isKnown: true };
    const short = readString(this.open, at, 2);
    if (short !== null) return { size: short.length + 1, isKnown: false }; // after it there can be another string that no code uses
    let [low, high] = [0, this.ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.ends[middle]! <= at) low = middle + 1;
      else high = middle;
    }
    return { size: low === this.ends.length ? 0 : memory.read(at, Number(this.ends[low]! - at)).length, isKnown: false };
  }

  /** The bytes there, or where a pointer that starts there goes. null: the second half of a pointer, or the distance to some code, as in the table of a switch that gander does not know. */
  at(start: Address, offset: number, size: number): Uint8Array | Address | null {
    const { memory } = this.open;
    const at = address(start + BigInt(offset));
    const inside = Number(at % BigInt(POINTER));
    const pointer = address(at - BigInt(inside));
    const to = memory.readPointer(pointer);
    if (to !== null && (memory.hasPointer(pointer) || (memory.fixedAddress && memory.mappingOf(to) !== null))) return inside === 0 ? to : null;
    return this.isDistance(start, offset) && (this.isDistance(start, offset - WORD) || this.isDistance(start, offset + WORD)) ? null : memory.read(at, Math.min(WORD, size - offset));
  }

  /** One alone is just a number. */
  private isDistance(start: Address, offset: number): boolean {
    const distance = this.open.memory.readInt32(address(start + BigInt(offset)));
    return offset >= 0 && distance !== null && !this.open.code.isData(address(BigInt.asUintN(64, start + BigInt(distance))));
  }
}
