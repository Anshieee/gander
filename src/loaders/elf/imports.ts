import { type Address, address as toAddress } from "../../shared/index.ts";
import type { EncodedImport, ImportLibrary } from "../image/import.ts";
import { CHOSEN, type ElfRelocation, RELATIVE, WRITES_ADDRESS } from "./details.ts";
import type { AddressRange, Mapping } from "../image/mapping.ts";
import type { Copy } from "../image/copy.ts";
import type { Pointer } from "../image/pointer.ts";
import type { ElfSection } from "./sections.ts";
import { type ElfSymbol, isUndefined, isWeak, symbolKind } from "./symbols.ts";

/** The ones for the places that only the code uses: GLOB_DAT and JUMP_SLOT. */
const WRITES_SLOT = new Set([6, 7]);

/** The relocation of x86-64 that copies the data of a symbol. */
const COPIES = 5;

/** The relocation of x86-64 for an address in the data. */
const ADDRESS = 1;

/** The sections that the linker makes for those places. When nothing outside can replace the symbol, a place there has the same relocation as any other pointer. */
const SLOTS = new Set([".got", ".got.plt"]);

type SectionPlace = Pick<ElfSection, "name" | "address" | "size">;

const slotTables = (sections: readonly SectionPlace[]) => sections.filter(({ name }) => SLOTS.has(name));
const isIn = (at: Address, ranges: readonly { address: bigint; size: bigint }[]) => ranges.some(({ address, size }) => at >= address && at < address + size);

export function describePointers(symbols: readonly ElfSymbol[], relocations: readonly ElfRelocation[], sections: readonly SectionPlace[]): Pointer[] {
  const tables = slotTables(sections);
  const isSlot = (at: Address) => isIn(at, tables);
  return relocations.flatMap(({ address: at, type, symbol: index, addend }) => {
    const symbol = symbols[index];
    if (type === RELATIVE) return [{ at, to: toAddress(BigInt.asUintN(64, addend)), slot: isSlot(at) }];
    if (WRITES_ADDRESS.has(type) && symbol && !isUndefined(symbol)) return [{ at, to: toAddress(BigInt.asUintN(64, symbol.value + addend)), slot: WRITES_SLOT.has(type) || isSlot(at) }];
    return [];
  });
}

export function findVariableSlots(symbols: readonly ElfSymbol[], relocations: readonly ElfRelocation[], sections: readonly SectionPlace[], mappings: readonly Mapping[], sealed: readonly AddressRange[]): Address[] {
  const written = mappings.filter(({ permissions }) => permissions.write);
  const tables = slotTables(sections);
  return relocations.flatMap(({ address: at, type, symbol }) => {
    const isImport = type === ADDRESS && symbols[symbol] !== undefined && isUndefined(symbols[symbol]);
    // Only the sections say which places of functions to choose from are for the code.
    const isChoice = type === CHOSEN && tables.length > 0 && !isIn(at, tables);
    return (isImport || isChoice) && isIn(at, written) && !isIn(at, sealed) ? [at] : [];
  });
}

export function describeCopies(symbols: readonly ElfSymbol[], relocations: readonly ElfRelocation[]): Copy[] {
  return relocations.flatMap(({ address: at, type, symbol: index }) => {
    const symbol = symbols[index];
    return type === COPIES && symbol ? [{ at, name: symbol.name, size: symbol.size }] : [];
  });
}

export function describeImports(symbols: readonly ElfSymbol[], relocations: readonly ElfRelocation[], libraryOf: (symbol: number) => ImportLibrary): EncodedImport[] {
  const slots = new Map<number, Address[]>();
  for (const { address, type, symbol } of relocations) {
    if (!WRITES_ADDRESS.has(type)) continue;
    const known = slots.get(symbol);
    if (known) known.push(address);
    else slots.set(symbol, [address]);
  }
  return symbols.flatMap((symbol, index) => {
    if (!isUndefined(symbol) || symbol.name === "") return [];
    const kind = symbolKind(symbol);
    return [{
      name: symbol.name,
      kind: kind === "function" || kind === "data" ? kind : "unknown",
      optional: isWeak(symbol),
      from: libraryOf(index),
      slots: slots.get(index) ?? [],
    }];
  });
}
