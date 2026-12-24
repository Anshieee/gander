import type { ElfFile } from "./elfFile.ts";
import { type ElfSection, SectionType } from "./sections.ts";
import { type ElfSymbol, readSymbols, SYMBOL_SIZE } from "./symbols.ts";

/** The number of the section does not fit in the symbol, and it is in a table of its own. */
const IN_OTHER_TABLE = 0xffff;

/** Reads the symbols for people and debuggers, which `strip` takes away. */
export function readStaticSymbols(file: ElfFile, sections: readonly ElfSection[]): ElfSymbol[] {
  const index = sections.findIndex(({ type }) => type === SectionType.symbols);
  const table = sections[index];
  if (!table) return [];
  const names = sections[table.link];
  if (!names) {
    file.report("symbols", "the table with the names is missing");
    return [];
  }
  const symbols = readSymbols(file, "symbols", table.offset, table.size / BigInt(SYMBOL_SIZE), file.strings("symbol names", names.offset, names.size));
  const other = sections.find(({ type, link }) => type === SectionType.symbolSections && link === index);
  if (!other) return symbols;
  const numbers = file.table({ what: "symbol sections", offset: other.offset, count: other.size / 4n, entrySize: 4 }, (view, at) => view.getUint32(at, true));
  return symbols.map((symbol, i) => (symbol.section === IN_OTHER_TABLE ? { ...symbol, section: numbers[i] ?? 0 } : symbol));
}
