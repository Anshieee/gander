import { address, fileOffset } from "../../shared/index.ts";
import type { Section } from "../image/section.ts";
import type { ElfFile } from "./elfFile.ts";
import type { ElfHeader } from "./header.ts";

export const SectionType = { null: 0, symbols: 2, relocations: 4, notes: 7, noBytes: 8, dynamicSymbols: 11, constructors: 14, symbolSections: 18, compactRelocations: 0x40000014 } as const;

export interface ElfSection { name: string; type: number; flags: bigint; address: bigint; offset: bigint; size: bigint; link: number; info: number; alignment: bigint }

const ENTRY_SIZE = 64;
export const IN_MEMORY = 2n;
export const EXECUTABLE = 4n;
/** Each thread has its own copy. */
const OF_THREAD = 0x400n;

export function readSections(file: ElfFile, header: ElfHeader): ElfSection[] {
  const { offset, count, entrySize } = header.sections;
  if (offset === 0n || count === 0n) return [];
  if (entrySize < ENTRY_SIZE) {
    file.report("section headers", `an entry has ${entrySize} bytes, and it needs ${ENTRY_SIZE}`);
    return [];
  }
  const entries = file.table({ what: "section headers", offset, count, entrySize }, (view, at) => ({
    name: view.getUint32(at, true),
    type: view.getUint32(at + 4, true),
    flags: view.getBigUint64(at + 8, true),
    address: view.getBigUint64(at + 16, true),
    offset: view.getBigUint64(at + 24, true),
    size: view.getBigUint64(at + 32, true),
    link: view.getUint32(at + 40, true),
    info: view.getUint32(at + 44, true),
    alignment: view.getBigUint64(at + 48, true),
  }));
  const table = entries[header.sectionNames];
  if (!table) file.report("section headers", "the table with the section names is missing");
  const names = table && file.strings("section names", table.offset, table.size);
  return entries.map((entry) => ({ ...entry, name: names?.at(entry.name) ?? "" }));
}

/** `strip` can put the debug information in a file of its own. That file lists the code and the data, but it does not have their bytes. */
export function hasOnlyDebugInfo(sections: readonly ElfSection[]): boolean {
  const code = sections.filter(({ flags }) => (flags & EXECUTABLE) !== 0n);
  return code.length > 0 && code.every(({ type }) => type === SectionType.noBytes);
}

/** The sections in the shape of the image. */
export function describeSections(file: ElfFile, sections: readonly ElfSection[]): Section[] {
  return sections.filter((section) => section.type !== SectionType.null).map((section) => {
    const inFile = section.type !== SectionType.noBytes;
    if (inFile) {
      const range = file.clip(section.offset, section.size);
      if (range.size < section.size) file.report("section headers", `${section.size - range.size} bytes of ${section.name} are outside the file`);
      file.claims.push({ ...range, level: "section", what: section.name });
    }
    return {
      name: section.name,
      size: section.size,
      // The zeros of the variables of a thread are only in the copies. The section after them has the same address.
      address: section.flags & IN_MEMORY && (inFile || !(section.flags & OF_THREAD)) ? address(section.address) : null,
      offset: inFile ? fileOffset(section.offset) : null,
      hasCode: (section.flags & EXECUTABLE) !== 0n,
    };
  });
}
