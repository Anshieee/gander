import { fileOffset } from "../../shared/index.ts";
import type { DebugSection } from "../image/debugSection.ts";
import { ElfFile } from "./elfFile.ts";
import { readHeader } from "./header.ts";
import { type ElfSection, readSections } from "./sections.ts";

const COMPRESSED = 0x800n;
/** Go before 1.19 and old versions of the GNU tools compress a section like this. */
const OLD_PREFIX = ".zdebug_";
const HEADER_SIZE = 24;
const FORMATS: Record<number, "zlib" | "zstd"> = { 1: "zlib", 2: "zstd" };

export function describeDebugSections(file: ElfFile, sections: readonly ElfSection[]): DebugSection[] {
  return sections.filter(({ name }) => name.startsWith(".debug_") || name.startsWith(OLD_PREFIX)).flatMap((section): DebugSection[] => {
    if (section.name.startsWith(OLD_PREFIX)) return describeOldSection(file, section);
    const { name } = section;
    const { offset, size } = file.clip(section.offset, section.size);
    if ((section.flags & COMPRESSED) === 0n) return [{ name, offset: fileOffset(offset), size, compression: null }];
    const header = file.entry(name, offset, HEADER_SIZE, (view, at) => ({ type: view.getUint32(at, true), size: view.getBigUint64(at + 8, true) }));
    if (!header) return [];
    const format = FORMATS[header.type];
    if (!format) {
      file.report(name, `the compression ${header.type} is not known`);
      return [];
    }
    const headerSize = BigInt(HEADER_SIZE);
    return [{ name, offset: fileOffset(offset + headerSize), size: size > headerSize ? size - headerSize : 0n, compression: { format, size: header.size } }];
  });
}

/** The debug information of a .dwo or a .dwp file. The names are the ones of a program, such as .debug_info and not .debug_info.dwo. */
export function readSplitSections(bytes: Uint8Array): DebugSection[] {
  const file = new ElfFile(bytes);
  const header = readHeader(file);
  const sections = header ? describeDebugSections(file, readSections(file, header)) : [];
  return sections.flatMap((section) => (section.name.endsWith(".dwo") ? [{ ...section, name: section.name.slice(0, -4) }] : section.name.endsWith("_index") ? [section] : []));
}

/** The text ZLIB, the size with the highest byte first, and then the compressed bytes. */
function describeOldSection(file: ElfFile, section: ElfSection): DebugSection[] {
  const name = section.name.replace(OLD_PREFIX, ".debug_");
  const { offset, size } = file.clip(section.offset, section.size);
  const header = file.entry(section.name, offset, 12, (view, at) => ({ mark: view.getUint32(at), size: view.getBigUint64(at + 4) }));
  if (header?.mark !== 0x5a4c4942) {
    file.report(section.name, "the header of the compressed bytes is missing");
    return [];
  }
  return [{ name, offset: fileOffset(offset + 12n), size: size > 12n ? size - 12n : 0n, compression: { format: "zlib", size: header.size } }];
}
