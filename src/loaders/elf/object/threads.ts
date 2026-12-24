import type { ElfSection } from "../sections.ts";
import { alignUp } from "./layout.ts";

/** The flag of a section with thread variables. */
export const THREAD = 0x400n;

/** Each thread has a copy of the sections with thread variables, one after the other. */
export function placeThreads(sections: readonly ElfSection[]) {
  const starts = new Map<ElfSection, bigint>();
  let size = 0n;
  let alignment = 1n;
  for (const section of sections) {
    if (!(section.flags & THREAD)) continue;
    starts.set(section, size = alignUp(size, section.alignment));
    size += section.size;
    if (section.alignment > alignment) alignment = section.alignment;
  }
  return { size: alignUp(size, alignment), start: (section: ElfSection) => starts.get(section) ?? 0n };
}
