import { type ElfSection, SectionType } from "../sections.ts";
import type { ElfSymbol } from "../symbols.ts";
import { alignUp } from "./layout.ts";

/** What a symbol has instead of a section. */
export const COMMON = 0xfff2;
const PAGE = 0x1000n;
const LARGEST = 1n << 40n;

/** C lets several files announce the same variable, and then the linker gives it a place. The value of the symbol is its alignment. */
export function placeCommon(symbols: readonly ElfSymbol[], start: bigint): { places: Map<number, bigint>; end: bigint; sections: ElfSection[] } {
  const places = new Map<number, bigint>();
  let end = start;
  for (const [index, { section, value, size }] of symbols.entries()) {
    if (section !== COMMON || size > LARGEST) continue;
    const at = alignUp(end, value > PAGE ? PAGE : value);
    places.set(index, at);
    end = at + size;
  }
  const section = { name: "(common variables)", type: SectionType.noBytes, flags: 3n, address: start, offset: 0n, size: end - start, link: 0, info: 0, alignment: PAGE };
  return { places, end: alignUp(end, PAGE), sections: end > start ? [section] : [] };
}
