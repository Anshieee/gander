import { unpack } from "../../debug/unpack.ts";
import { describeDebugSections } from "../debugSections.ts";
import type { ElfFile } from "../elfFile.ts";
import { type ElfSection, SectionType } from "../sections.ts";

/** The relocations count the bytes that a section has without compression, so those bytes go after the file. */
export function unpackSections(file: ElfFile, sections: readonly ElfSection[]): { bytes: Uint8Array; sections: ElfSection[] } {
  const relocated = new Set(sections.flatMap(({ type, info }) => (type === SectionType.relocations ? [sections[info]] : [])));
  const added: Uint8Array[] = [];
  let end = file.bytes.length;
  const changed = sections.map((section) => {
    if (!relocated.has(section)) return section;
    const [described] = section.flags & 0x800n || section.name.startsWith(".zdebug_") ? describeDebugSections(file, [section]) : [];
    if (!described?.compression) return section;
    try {
      const bytes = unpack(described, file.bytes);
      const offset = BigInt(end);
      added.push(bytes);
      end += bytes.length;
      return { ...section, name: described.name, offset, size: BigInt(bytes.length), flags: section.flags & ~0x800n };
    } catch {
      return section; // the reader of the debug information says what is wrong
    }
  });
  const bytes = new Uint8Array(end);
  bytes.set(file.bytes);
  let at = file.bytes.length;
  for (const part of added) {
    bytes.set(part, at);
    at += part.length;
  }
  return { bytes, sections: changed };
}
