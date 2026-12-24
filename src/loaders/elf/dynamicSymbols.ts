import { type Dynamic, DynamicTag } from "./dynamic.ts";
import type { ElfRelocation } from "./details.ts";
import type { ElfFile } from "./elfFile.ts";
import { type ElfSection, SectionType } from "./sections.ts";
import { type ElfSymbol, readSymbols, SYMBOL_SIZE } from "./symbols.ts";

/**
 * The file does not say how many dynamic symbols it has, so this takes the highest number that
 * something gives. The hash table alone is not enough: GNU ld leaves imports out of it.
 */
export function readDynamicSymbols(file: ElfFile, dynamic: Dynamic, sections: readonly ElfSection[], relocations: readonly ElfRelocation[]): ElfSymbol[] {
  const offset = dynamic.offset(DynamicTag.symbols, "dynamic symbols");
  if (offset === null) return [];
  const section = sections.find(({ type }) => type === SectionType.dynamicSymbols);
  let count = section ? Number(section.size / BigInt(SYMBOL_SIZE)) : 0;
  count = Math.max(count, countInHash(file, dynamic), countInGnuHash(file, dynamic));
  for (const { symbol } of relocations) count = Math.max(count, symbol + 1);
  return readSymbols(file, "dynamic symbols", offset, BigInt(count), dynamic.strings);
}

function countInHash(file: ElfFile, dynamic: Dynamic): number {
  const offset = dynamic.offset(DynamicTag.hash, "symbol hash table");
  return offset === null ? 0 : file.entry("symbol hash table", offset, 8, (view, at) => view.getUint32(at + 4, true)) ?? 0;
}

function countInGnuHash(file: ElfFile, dynamic: Dynamic): number {
  const what = "GNU symbol hash table";
  const offset = dynamic.offset(DynamicTag.gnuHash, what);
  const header = offset === null ? null : file.entry(what, offset, 16, (view, at) => ({
    buckets: view.getUint32(at, true),
    firstSymbol: view.getUint32(at + 4, true),
    filterWords: view.getUint32(at + 8, true),
  }));
  if (offset === null || !header) return 0;

  const buckets = offset + 16n + BigInt(header.filterWords) * 8n;
  const starts = file.table({ what, offset: buckets, count: BigInt(header.buckets), entrySize: 4 }, (view, at) => view.getUint32(at, true));
  const last = starts.reduce((a, b) => Math.max(a, b), 0);
  if (last < header.firstSymbol) return header.firstSymbol;

  // The chain of the last bucket ends at the last symbol. Its end has the lowest bit set.
  const chains = buckets + BigInt(header.buckets) * 4n;
  const { bytes } = file;
  for (let symbol = last; ; symbol++) {
    const at = Number(chains) + (symbol - header.firstSymbol) * 4;
    if (at >= bytes.length || bytes[at]! & 1) return symbol + 1;
  }
}
