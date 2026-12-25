import type { Decoder } from "../../decoder/index.ts";
import { isArchive, type ObjectLink, type ObjectName, type ObjectPart, readArchive, readObjectParts } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import { fixedRanges, hashStart, hashWhole, type Library, type Link, type LinkKind, type Part, START } from "./library.ts";
import { compareNames } from "../orderNames.ts";

/** What the linker does with each type of the x86-64 psABI: the bytes that it can change, and what they mean. The others are like the first one. */
const LINKS: Record<number, Pick<Link, "kind" | "from" | "to">> = {
  0: { kind: "other", from: 0, to: 4 },
  1: { kind: "pointer", from: 0, to: 8 },
  2: { kind: "relative", from: 0, to: 4 },
  4: { kind: "relative", from: 0, to: 4 },
  9: { kind: "table", from: -2, to: 4 },
  10: { kind: "address", from: 0, to: 4 },
  11: { kind: "address", from: 0, to: 4 },
  17: { kind: "other", from: 0, to: 8 },
  18: { kind: "other", from: 0, to: 8 },
  19: { kind: "other", from: -4, to: 12 }, // with the call after it
  20: { kind: "other", from: -3, to: 10 },
  22: { kind: "other", from: -3, to: 4 },
  24: { kind: "other", from: 0, to: 8 },
  25: { kind: "other", from: 0, to: 8 },
  33: { kind: "other", from: 0, to: 8 },
  34: { kind: "other", from: -3, to: 4 },
  35: { kind: "other", from: 0, to: 2 },
  41: { kind: "table", from: -2, to: 4 },
  42: { kind: "table", from: -3, to: 4 },
};
const CALL = 4;
/** Where an instruction ends, from a link in it, when nothing is after the link. */
const USUAL_END = 4;

/** Learns the functions of a library from its archives and object files. null: they have no code for x86-64. */
export function makeLibrary({ name, version }: Pick<Library, "name" | "version">, files: readonly Uint8Array[], decoder: Decoder): Library | null {
  const objects = files.flatMap((bytes) => (isArchive(bytes) ? [...readArchive(bytes)] : [{ bytes }])).map((member) => readObjectParts(member.bytes) ?? []).filter((parts) => parts.length > 0);
  if (objects.length === 0) return null;
  const all = objects.flat();
  // The linker takes the first object that has a name.
  const global = new Map<string, number>();
  for (const [index, { names }] of all.entries()) for (const { name, binding } of names) if (binding !== "local" && !global.has(name)) global.set(name, index);

  const outside = new Map<string, number>();
  const parts: Part[] = [];
  let sections = 0;
  for (const object of objects) {
    const first = parts.length;
    const bySection = Map.groupBy(object.entries(), ([, { section }]) => section);
    const numbers = new Map([...bySection.keys()].map((section) => [section, sections++]));
    for (const part of object) {
      const ends = new InstructionEnds(part, decoder);
      const links = part.links.map((link) => {
        const shape = LINKS[link.type] ?? LINKS[0]!;
        return { at: link.at, ...shape, ...findTarget(link, shape.kind, ends) };
      });
      parts.push(describePart(part, numbers.get(part.section)!, links));
    }

    function findTarget({ at, type, to, addend }: ObjectLink, kind: LinkKind, ends: InstructionEnds): Pick<Link, "distance" | "target"> {
      const counted = kind === "table" ? USUAL_END : kind !== "relative" ? 0 : type === CALL || to.kind === "name" ? USUAL_END : ends.after(at);
      if (to.kind === "name") {
        const known = global.get(to.name) ?? outside.get(to.name) ?? all.length + outside.size;
        if (known === all.length + outside.size) outside.set(to.name, known);
        return { distance: kind === "table" ? counted : 0 - addend, target: known };
      }
      const offset = to.offset + addend + counted;
      const there = bySection.get(to.section) ?? [];
      const found = there[countWhile(there.length, (i) => there[i]![1].offset <= offset) - 1];
      return found && offset < found[1].offset + Math.max(found[1].bytes.length, 1) ? { distance: counted - (offset - found[1].offset), target: first + found[0] } : { distance: 0, target: null };
    }
  }
  return { name, version, architecture: "x86-64", parts, outside: [...outside.keys()] };
}

function describePart({ kind, offset, names, bytes }: ObjectPart, section: number, links: readonly Link[]): Part {
  const ranges = kind === "code" ? fixedRanges(bytes.length, links) : [];
  const size = ranges[0]?.[0] === 0 ? Math.min(ranges[0][1], START) : 0;
  return {
    kind, section, offset, links, isCopied: names.every(({ binding }) => binding === "weak"), names: orderNames(kind === "code" ? names : names.flatMap(withoutNumber)), size: bytes.length,
    fixed: ranges.reduce((sum, [start, end]) => sum + end - start, 0),
    start: { size, hash: kind === "code" ? hashStart(bytes, 0, size) : 0 },
    hash: kind === "code" ? hashWhole(bytes, 0, ranges) : 0,
  };
}

const orderNames = (names: readonly ObjectName[]) => [...new Set([...names].sort(compareNames).map(({ name }) => name))];

/** What a compiler calls something that has no name in the source: GCC a table of a switch, and Rust a constant. */
const UNNAMED = /^(?:CSWTCH$|dummy$|__func__|__PRETTY_FUNCTION__|\.|anon\.[0-9a-f]{32})/;

/** The compiler makes `cache.12` from a variable in a function, with another number in each program. */
export function withoutNumber(name: ObjectName): ObjectName[] {
  if (UNNAMED.test(name.name)) return [];
  if (name.binding !== "local") return [name];
  const [, own] = /^(.+?)(?:\.\d+)*$/.exec(name.name)!;
  return UNNAMED.test(own!) ? [] : [{ ...name, name: own! }];
}

/** How many are true, of `length` that are true until one is not. */
function countWhile(length: number, isTrue: (index: number) => boolean): number {
  let [low, high] = [0, length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (isTrue(middle)) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Where the instructions of a part end. An instruction can have a number after the distance that it has, and it counts from its end. */
class InstructionEnds {
  private ends: number[] | undefined;

  constructor(private readonly part: ObjectPart, private readonly decoder: Decoder) {}

  /** How many bytes there are from a place in an instruction to its end. */
  after(at: number): number {
    if (this.part.kind === "data") return USUAL_END;
    const ends = (this.ends ??= this.find());
    const end = ends[countWhile(ends.length, (i) => ends[i]! <= at)];
    return end === undefined ? USUAL_END : end - at;
  }

  private find(): number[] {
    const { bytes } = this.part;
    const code = this.decoder.load(address(0n), bytes);
    const ends: number[] = [];
    for (let at = 0; at < bytes.length;) {
      const block = code.block(at);
      const last = block.at(-1);
      at = !last ? at + 1 : last.flow.kind === "invalid" ? last.offset + 1 : last.offset + last.size; // the decoder does not know the last instructions of Intel
      for (const { offset, size } of block) ends.push(offset + size);
    }
    return ends;
  }
}
