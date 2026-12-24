import { fileOffset } from "../../shared/index.ts";
import type { DebugSection } from "../image/debugSection.ts";
import type { ElfFile } from "./elfFile.ts";
import type { ElfSection } from "./sections.ts";

const COMPRESSED = 0x800n;
const HEADER_SIZE = 24;
const FORMATS: Record<number, "zlib" | "zstd"> = { 1: "zlib", 2: "zstd" };

export function describeDebugSections(file: ElfFile, sections: readonly ElfSection[]): DebugSection[] {
  return sections.filter(({ name }) => name.startsWith(".debug_")).flatMap((section): DebugSection[] => {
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
