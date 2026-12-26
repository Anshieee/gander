import { type Address, address as toAddress } from "../../shared/index.ts";
import type { EncodedImport, ImportLibrary } from "../image/import.ts";
import { type ElfRelocation, RELATIVE, WRITES_ADDRESS } from "./details.ts";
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

export function describePointers(symbols: readonly ElfSymbol[], relocations: readonly ElfRelocation[], sections: readonly Pick<ElfSection, "name" | "address" | "size">[]): Pointer[] {
  const tables = sections.filter(({ name }) => SLOTS.has(name));
  const isSlot = (at: Address) => tables.some(({ address, size }) => at >= address && at < address + size);
  return relocations.flatMap(({ address: at, type, symbol: index, addend }) => {
    const symbol = symbols[index];
    if (type === RELATIVE) return [{ at, to: toAddress(BigInt.asUintN(64, addend)), slot: isSlot(at) }];
    if (WRITES_ADDRESS.has(type) && symbol && !isUndefined(symbol)) return [{ at, to: toAddress(BigInt.asUintN(64, symbol.value + addend)), slot: WRITES_SLOT.has(type) || isSlot(at) }];
    return [];
  });
}

export function findImportVariables(symbols: readonly ElfSymbol[], relocations: readonly ElfRelocation[], mappings: readonly Mapping[], sealed: readonly AddressRange[]): Address[] {
  const isIn = (at: Address, ranges: readonly AddressRange[]) => ranges.some(({ address, size }) => at >= address && at < address + size);
  const written = mappings.filter(({ permissions }) => permissions.write);
  return relocations.flatMap(({ address: at, type, symbol }) => (type === ADDRESS && symbols[symbol] && isUndefined(symbols[symbol]) && isIn(at, written) && !isIn(at, sealed) ? [at] : []));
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
