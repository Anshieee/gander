import type { ElfFile } from "./elfFile.ts";

export interface ElfHeader {
  type: number;
  machine: number;
  entry: bigint;
  segments: { offset: bigint; count: bigint; entrySize: number };
  sections: { offset: bigint; count: bigint; entrySize: number };
  sectionNames: number;
}

const EXTENDED = 0xffff;

/** Reads the header of a 64-bit little-endian file. */
export function readHeader(file: ElfFile): ElfHeader | null {
  const raw = file.entry("header", 0n, 64, (view, at) => ({
    type: view.getUint16(at + 16, true),
    machine: view.getUint16(at + 18, true),
    entry: view.getBigUint64(at + 24, true),
    segments: { offset: view.getBigUint64(at + 32, true), entrySize: view.getUint16(at + 54, true), count: BigInt(view.getUint16(at + 56, true)) },
    sections: { offset: view.getBigUint64(at + 40, true), entrySize: view.getUint16(at + 58, true), count: BigInt(view.getUint16(at + 60, true)) },
    sectionNames: view.getUint16(at + 62, true),
  }));
  if (!raw || raw.sections.offset === 0n) return raw;

  // Counts that do not fit in 16 bits are in the first section header.
  const extended = raw.sections.count === 0n || raw.sectionNames === EXTENDED || raw.segments.count === BigInt(EXTENDED);
  const first = extended && file.entry("section headers", raw.sections.offset, 64, (view, at) => ({
    size: view.getBigUint64(at + 32, true),
    link: view.getUint32(at + 40, true),
    info: view.getUint32(at + 44, true),
  }));
  if (!first) return raw;
  return {
    ...raw,
    segments: { ...raw.segments, count: raw.segments.count === BigInt(EXTENDED) ? BigInt(first.info) : raw.segments.count },
    sections: { ...raw.sections, count: raw.sections.count || first.size },
    sectionNames: raw.sectionNames === EXTENDED ? first.link : raw.sectionNames,
  };
}
