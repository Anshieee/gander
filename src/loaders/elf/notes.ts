import type { ElfFile } from "./elfFile.ts";
import { type ElfSection, SectionType } from "./sections.ts";
import { type Segment, SegmentType } from "./segments.ts";

const GNU = "474e5500";
const BUILD_ID = 3;
const align = (size: bigint) => (size + 3n) & ~3n;

/**
 * The ID that the linker gave to this build. It connects the file with its debug information.
 * Go puts it in a section that no segment has.
 */
export function readBuildId(file: ElfFile, segments: readonly Segment[], sections: readonly ElfSection[]): string | null {
  const ranges = [
    ...segments.filter(({ type }) => type === SegmentType.note).map(({ offset, fileSize }) => ({ start: offset, end: offset + fileSize })),
    ...sections.filter(({ type }) => type === SectionType.notes).map(({ offset, size }) => ({ start: offset, end: offset + size })),
  ];
  for (const { start, end } of ranges) {
    let offset = start;
    while (offset + 12n <= end) {
      const note = file.entry("notes", offset, 12, (view, at) => ({
        nameSize: BigInt(view.getUint32(at, true)),
        size: BigInt(view.getUint32(at + 4, true)),
        type: view.getUint32(at + 8, true),
      }));
      if (!note) break;
      const name = file.clip(offset + 12n, note.nameSize);
      const content = file.clip(offset + 12n + align(note.nameSize), note.size);
      if (note.type === BUILD_ID && toHex(file, name) === GNU) {
        file.claims.push({ offset, size: content.offset + content.size - offset, level: "decoded", what: "build ID" });
        return toHex(file, content);
      }
      offset += 12n + align(note.nameSize) + align(note.size);
    }
  }
  return null;
}

function toHex(file: ElfFile, { offset, size }: { offset: bigint; size: bigint }): string {
  return file.bytes.subarray(Number(offset), Number(offset + size)).toHex();
}
