import { ElfFile } from "../elfFile.ts";
import { readHeader } from "../header.ts";
import { readTable } from "../relocations.ts";
import { EXECUTABLE, IN_MEMORY, readSections, SectionType } from "../sections.ts";
import { readStaticSymbols } from "../staticSymbols.ts";
import { type ElfSymbol, isUndefined, isWeak, symbolKind } from "../symbols.ts";

/** What a relocation goes to: a name that another object can have, or a place in a section of this one. */
export type LinkTarget = { kind: "name"; name: string } | { kind: "place"; section: number; offset: number };

/** A relocation inside of a part. `type` is the number of the x86-64 psABI. */
export interface ObjectLink { at: number; type: number; to: LinkTarget; addend: number }

/** A function or a variable of an object file, as the compiler wrote it for the linker. */
export interface ObjectPart {
  kind: "code" | "data";
  section: number;
  /** In its section. */
  offset: number;
  names: readonly ObjectName[];
  bytes: Uint8Array;
  links: readonly ObjectLink[];
}

export interface ObjectName { name: string; binding: "local" | "global" | "weak" }

const X86_64 = 62;
const OBJECT = 1;
const FUNCTION = 2;
const RESERVED_SECTIONS = 0xff00;

/** No compiler writes a control character in a name. */
const isUsual = (name: string) => !/[\0-\x1f]/.test(name);

/** The functions and the variables of an object file for x86-64, before a linker changes them. null: it is another kind of file. */
export function readObjectParts(bytes: Uint8Array): ObjectPart[] | null {
  if (bytes[0] !== 0x7f || bytes[1] !== 0x45 || bytes[4] !== 2 || bytes[5] !== 1) return null;
  const file = new ElfFile(bytes);
  const header = readHeader(file);
  if (header?.machine !== X86_64 || header.type !== OBJECT) return null;
  const sections = readSections(file, header);
  const symbols = readStaticSymbols(file, sections);
  const isPlaced = ({ section }: ElfSymbol) => section > 0 && section < Math.max(RESERVED_SECTIONS, sections.length) && sections[section] !== undefined;

  const links = new Map<number, ObjectLink[]>();
  for (const { type, offset, size, info } of sections) {
    if (type !== SectionType.relocations) continue;
    links.set(info, readTable(file, "relocations", offset, size).flatMap(({ address, type, symbol, addend }) => {
      const to = symbols[symbol];
      return to && isUsual(to.name) ? [{ at: Number(address), type, addend: Number(addend), to: targetOf(to) }] : [];
    }).sort((a, b) => a.at - b.at));
  }

  // Assembly and the start files of GCC often do not say how long a function is. Then it goes on until the next symbol.
  const places = new Map([...Map.groupBy(symbols.filter(isPlaced), ({ section }) => section)].map(([section, all]) => [section, BigUint64Array.from(all, ({ value }) => value).sort()]));
  const sizeWithout = ({ section, value, type }: ElfSymbol) => (type === FUNCTION ? (findNext(places.get(section)!, value) ?? sections[section]!.size) - value : 0n);
  const named = symbols.filter((symbol) => isPlaced(symbol) && symbol.name !== "" && isUsual(symbol.name) && symbolKind(symbol) !== undefined);
  return [...Map.groupBy(named, ({ section, value }) => `${section} ${value}`).values()].flatMap((group): ObjectPart[] => {
    const { section: number, value } = group[0]!;
    const section = sections[number]!;
    const size = group.reduce((most, { size }) => (size > most ? size : most), 0n) || sizeWithout(group[0]!);
    const last = value + size < section.size ? value + size : section.size;
    if (last <= value || !(section.flags & IN_MEMORY)) return [];
    const [start, end] = [Number(value), Number(last)];
    const from = Number(section.offset) + start;
    if (section.type !== SectionType.noBytes && from + end - start > bytes.length) return []; // the file is cut
    return [{
      kind: section.flags & EXECUTABLE ? "code" : "data",
      section: number, offset: start,
      names: group.map((symbol) => ({ name: symbol.name, binding: symbol.binding === 0 ? "local" : isWeak(symbol) ? "weak" : "global" })),
      bytes: section.type === SectionType.noBytes ? new Uint8Array() : bytes.subarray(from, from + end - start),
      links: linksBetween(links.get(number) ?? [], start, end),
    }];
  }).sort((a, b) => a.section - b.section || a.offset - b.offset);
}

/** `links`: in order. */
function linksBetween(links: readonly ObjectLink[], start: number, end: number): ObjectLink[] {
  let [first, after] = [0, links.length];
  while (first < after) {
    const middle = (first + after) >> 1;
    if (links[middle]!.at < start) first = middle + 1;
    else after = middle;
  }
  const found: ObjectLink[] = [];
  for (let i = first; i < links.length && links[i]!.at < end; i++) found.push({ ...links[i]!, at: links[i]!.at - start });
  return found;
}

function findNext(sorted: BigUint64Array, after: bigint): bigint | null {
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! <= after) low = middle + 1;
    else high = middle;
  }
  return sorted[low] ?? null;
}

const targetOf = (symbol: ElfSymbol): LinkTarget => (isUndefined(symbol) || symbol.binding !== 0
  ? { kind: "name", name: symbol.name }
  : { kind: "place", section: symbol.section, offset: Number(symbol.value) });
