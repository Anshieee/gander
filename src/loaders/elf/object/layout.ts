import type { ElfFile } from "../elfFile.ts";
import { type ElfSection, EXECUTABLE, IN_MEMORY, SectionType } from "../sections.ts";
import { type Segment, SegmentType } from "../segments.ts";

/** Where Ghidra puts an object file too. */
const BASE = 0x100000n;
const PAGE = 0x1000n;
const WRITABLE = 1n;
/** A damaged file can ask for more memory than there are addresses. */
const LARGEST = 1n << 40n;

export const alignUp = (value: bigint, alignment: bigint) => (alignment > 1n ? ((value + alignment - 1n) / alignment) * alignment : value);

/** Read, and maybe write and run, as a segment says it. */
const permissionsOf = (flags: bigint) => 4 | (flags & WRITABLE ? 2 : 0) | (flags & EXECUTABLE ? 1 : 0);

/**
 * Gives an address to each section that will be in memory. The others are at 0. Each page has one kind of
 * permissions, so when the next section has others there is one more page between them. `end`: the first
 * address after all.
 */
export function layOut(file: ElfFile, sections: readonly ElfSection[]): { sections: ElfSection[]; end: bigint } {
  const addresses = new Map<ElfSection, bigint>();
  const sizes = new Map<ElfSection, bigint>();
  let move = BASE;
  let last: number | null = null;
  const inMemory = sections.filter(({ flags }) => flags & IN_MEMORY);
  const inFile = inMemory.filter(({ type }) => type !== SectionType.noBytes).sort((a, b) => (a.offset < b.offset ? -1 : a.offset > b.offset ? 1 : 0));
  for (const section of inFile) {
    const { offset, size } = file.clip(section.offset, section.size);
    const permissions = permissionsOf(section.flags);
    if (last !== null && permissions !== last && size > 0n) move += PAGE;
    if (size > 0n) last = permissions;
    addresses.set(section, move + offset);
    sizes.set(section, size);
  }
  let end = alignUp(move + BigInt(file.bytes.length), PAGE);
  last = null;
  for (const section of inMemory) {
    if (section.type !== SectionType.noBytes) continue;
    const size = section.size > LARGEST ? 0n : section.size;
    if (size < section.size) file.report("section headers", `${section.name} says that it has 0x${section.size.toString(16)} bytes`);
    const permissions = permissionsOf(section.flags);
    const address = alignUp(end, last !== null && permissions !== last || section.alignment > PAGE ? PAGE : section.alignment);
    last = permissions;
    addresses.set(section, address);
    sizes.set(section, size);
    end = address + size;
  }
  return { sections: sections.map((section) => ({ ...section, address: addresses.get(section) ?? 0n, size: sizes.get(section) ?? section.size })), end: alignUp(end, PAGE) };
}

/** The memory of the sections. The ones that are together and have the same permissions are one segment, because there can be thousands. */
export function segmentsOf(sections: readonly ElfSection[]): Segment[] {
  const segments: Segment[] = [];
  const inMemory = sections.filter(({ flags, size }) => flags & IN_MEMORY && size > 0n).sort((a, b) => (a.address < b.address ? -1 : a.address > b.address ? 1 : 0));
  for (const { address, offset, size, type, flags: sectionFlags, alignment } of inMemory) {
    const flags = permissionsOf(sectionFlags);
    const isEmpty = type === SectionType.noBytes;
    const last = segments.at(-1);
    const lastEnd = last ? last.address + last.memorySize : 0n;
    if (last && last.flags === flags && isEmpty === (last.fileSize === 0n) && address >= lastEnd && address - lastEnd < (alignment > 16n ? alignment : 16n)) {
      last.memorySize = address + size - last.address;
      if (!isEmpty) last.fileSize = last.memorySize;
    } else {
      segments.push({ type: SegmentType.load, flags, offset: isEmpty ? 0n : offset, address, fileSize: isEmpty ? 0n : size, memorySize: size, alignment });
    }
  }
  return segments;
}
