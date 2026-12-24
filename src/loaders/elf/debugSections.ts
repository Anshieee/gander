import { fileOffset } from "../../shared/index.ts";
import type { DebugSection } from "../image/debugSection.ts";
import type { ElfFile } from "./elfFile.ts";
import type { ElfSection } from "./sections.ts";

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
