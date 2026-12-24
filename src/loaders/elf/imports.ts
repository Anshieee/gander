import { type Address, address as toAddress } from "../../shared/index.ts";
import type { EncodedImport, ImportLibrary } from "../image/import.ts";
import { type ElfRelocation, RELATIVE } from "./details.ts";
import type { Pointer } from "../image/pointer.ts";
import { type ElfSymbol, isUndefined, isWeak, symbolKind } from "./symbols.ts";

/** The relocations of x86-64 that write the address of a symbol: 64, GLOB_DAT and JUMP_SLOT. */
const WRITES_ADDRESS = new Set([1, 6, 7]);

/** The ones for the places that only the code uses: GLOB_DAT and JUMP_SLOT. */
const WRITES_SLOT = new Set([6, 7]);

export function describePointers(symbols: readonly ElfSymbol[], relocations: readonly ElfRelocation[]): Pointer[] {
  return relocations.flatMap(({ address: at, type, symbol: index, addend }) => {
    const symbol = symbols[index];
    if (type === RELATIVE) return [{ at, to: toAddress(BigInt.asUintN(64, addend)), slot: false }];
    if (WRITES_ADDRESS.has(type) && symbol && !isUndefined(symbol)) return [{ at, to: toAddress(BigInt.asUintN(64, symbol.value + addend)), slot: WRITES_SLOT.has(type) }];
    return [];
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
