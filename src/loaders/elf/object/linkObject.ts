import { type Address, address } from "../../../shared/index.ts";
import type { EncodedImport } from "../../image/import.ts";
import type { Pointer } from "../../image/pointer.ts";
import type { ElfRelocation } from "../details.ts";
import type { ElfFile } from "../elfFile.ts";
import { readTable } from "../relocations.ts";
import { type ElfSection, EXECUTABLE, IN_MEMORY, SectionType } from "../sections.ts";
import type { Segment } from "../segments.ts";
import { type ElfSymbol, isUndefined } from "../symbols.ts";
import { Externals } from "./externals.ts";
import { COMMON, placeCommon } from "./common.ts";
import { layOut, segmentsOf } from "./layout.ts";
import { KINDS, NOTHING } from "./relocationKind.ts";
import { placeThreads, THREAD } from "./threads.ts";
import { unpackSections } from "./unpackSections.ts";
import { findUses } from "./uses.ts";

const ABSOLUTE = 0xfff1;
const THREAD_VARIABLE = 6;

/** An object file with the addresses that a linker would give. */
export interface LinkedObject {
  /** With the relocations done. Its offsets are those of the file, and what gander adds comes after them. */
  file: ElfFile;
  sections: ElfSection[];
  segments: Segment[];
  /** The values are addresses. */
  symbols: ElfSymbol[];
  /** Of the sections in memory. */
  relocations: ElfRelocation[];
  pointers: Pointer[];
  imports: EncodedImport[];
}

/** The relocations of one section, with the place of each one in the section. */
export interface Table { target: ElfSection; relocations: ElfRelocation[] }

/** Does the work of a linker with one file, so that the rest of gander reads it like a program. */
export function linkObject(original: ElfFile, headers: readonly ElfSection[], symbols: readonly ElfSymbol[]): LinkedObject {
  const unpacked = unpackSections(original, headers);
  const laid = layOut(original, unpacked.sections);
  const tables = laid.sections.flatMap((section): Table[] => {
    const target = laid.sections[section.info];
    if (section.type !== SectionType.relocations || !target || target.type === SectionType.noBytes) return [];
    return [{ target, relocations: readTable(original, "relocations", section.offset, section.size) }];
  });
  const compact = laid.sections.filter(({ type }) => type === SectionType.compactRelocations);
  if (compact.length > 0) original.report("relocations", `gander does not read ${compact.map(({ name }) => name).join(", ")}, so the calls and the addresses there are wrong`);
  const common = placeCommon(symbols, laid.end);
  const uses = findUses(tables, unpacked.bytes, symbols);
  const externals = new Externals(symbols, uses, common.end, BigInt(unpacked.bytes.length));
  const bytes = new Uint8Array(unpacked.bytes.length + externals.stubs.length);
  bytes.set(unpacked.bytes);
  bytes.set(externals.stubs, unpacked.bytes.length);

  const threads = placeThreads(laid.sections);
  const addressOf = (index: number): bigint | null => {
    const symbol = symbols[index];
    if (!symbol) return null;
    if (isUndefined(symbol)) return index === 0 ? 0n : externals.places.get(index) ?? null;
    if (symbol.section === ABSOLUTE) return symbol.value;
    if (symbol.section === COMMON) return common.places.get(index) ?? null;
    const section = laid.sections[symbol.section];
    if (!section) return null;
    return symbol.type === THREAD_VARIABLE || section.flags & THREAD ? symbol.value + threads.start(section) : section.address + symbol.value;
  };

  const relocations: ElfRelocation[] = [];
  const pointers: Pointer[] = [];
  const inData = new Map<number, Address[]>();
  const unknown = new Map<number, number>();
  const view = new DataView(bytes.buffer);
  for (const { target, relocations: table } of tables) {
    const inMemory = (target.flags & IN_MEMORY) !== 0n;
    for (const relocation of table) {
      const { address: place, type, symbol, addend } = relocation;
      const at = target.address + place;
      if (inMemory) relocations.push({ ...relocation, address: address(BigInt.asUintN(64, at)) });
      if (NOTHING.has(type)) continue;
      const kind = KINDS.get(type);
      if (!kind || place + BigInt(kind.size) > target.size) {
        unknown.set(type, (unknown.get(type) ?? 0) + 1);
        continue;
      }
      const isPointer = inMemory && type === 1 && !(target.flags & EXECUTABLE);
      const isExternal = symbol !== 0 && symbols[symbol] !== undefined && isUndefined(symbols[symbol]);
      if (isPointer && isExternal) {
        const known = inData.get(symbol);
        if (known) known.push(address(at));
        else inData.set(symbol, [address(at)]);
        continue;
      }
      const value = kind.value === "slot" ? externals.slots.get(symbol) ?? null
        : kind.value === "size" ? symbols[symbol]?.size ?? null
        : addressOf(symbol);
      if (value === null) continue;
      const result = value + addend - (kind.isRelative ? at : 0n) - (kind.fromEnd ? threads.size : 0n);
      if (isPointer) pointers.push({ at: address(at), to: address(BigInt.asUintN(64, result)), slot: false });
      write(view, Number(target.offset + place), kind.size, result);
    }
  }
  if (unknown.size > 0) original.report("relocations", `gander did not do some: ${[...unknown].map(([type, count]) => `${count} of type ${type}`).join(", ")}`);
  return {
    file: original.withBytes(bytes),
    sections: [...laid.sections, ...common.sections, ...externals.sections],
    segments: [...segmentsOf([...laid.sections, ...common.sections]), ...externals.segments],
    symbols: symbols.map((symbol, index) => {
      // Code can use a variable of another file, and then the variable has a name like the ones of this file.
      const isPlaced = isUndefined(symbol) && uses.get(index)?.isCalled !== true && externals.places.has(index);
      const value = addressOf(index);
      return value === null || (isUndefined(symbol) && !isPlaced) ? symbol : { ...symbol, value, section: isPlaced ? headers.length : symbol.section };
    }),
    relocations,
    pointers: [...pointers, ...externals.pointers(addressOf)],
    imports: externals.imports(uses, inData),
  };
}

function write(view: DataView, at: number, size: 1 | 2 | 4 | 8, value: bigint): void {
  if (at + size > view.byteLength) return;
  if (size === 8) view.setBigInt64(at, BigInt.asIntN(64, value), true);
  else if (size === 4) view.setInt32(at, Number(BigInt.asIntN(32, value)), true);
  else if (size === 2) view.setInt16(at, Number(BigInt.asIntN(16, value)), true);
  else view.setInt8(at, Number(BigInt.asIntN(8, value)));
}
