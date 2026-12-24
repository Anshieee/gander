import { EXECUTABLE, IN_MEMORY } from "../sections.ts";
import type { ElfSymbol } from "../symbols.ts";
import type { Table } from "./linkObject.ts";
import { KINDS } from "./relocationKind.ts";

/** How the code and the data use one symbol. */
export interface SymbolUse { isCalled: boolean; needsSlot: boolean; needsPlace: boolean; lastByte: bigint }

/** What the code and the data need from each symbol. */
export function findUses(tables: readonly Table[], bytes: Uint8Array, symbols: readonly ElfSymbol[]): Map<number, SymbolUse> {
  const uses = new Map<number, SymbolUse>();
  for (const { target, relocations } of tables) {
    if (!(target.flags & IN_MEMORY)) continue;
    const hasCode = (target.flags & EXECUTABLE) !== 0n;
    for (const { address: place, type, symbol, addend } of relocations) {
      const kind = KINDS.get(type);
      if (!kind || !symbols[symbol] || symbol === 0) continue;
      let use = uses.get(symbol);
      if (!use) uses.set(symbol, use = { isCalled: false, needsSlot: false, needsPlace: false, lastByte: 0n });
      if (kind.value === "slot") use.needsSlot = true;
      else if (hasCode && type !== 1 && isCall(bytes, Number(target.offset + place), type)) use.isCalled = true;
      else if (hasCode || type !== 1) use.needsPlace = true; // the data can have the address of an import, like the data of a program
      if (addend > use.lastByte) use.lastByte = addend;
    }
  }
  return uses;
}

/** call, jmp and the conditional jumps. Old assemblers use the same relocation for them and for data. */
function isCall(bytes: Uint8Array, at: number, type: number): boolean {
  if (type === 4) return true;
  if (type !== 2) return false;
  const [before, opcode] = [bytes[at - 2], bytes[at - 1]!];
  return opcode === 0xe8 || opcode === 0xe9 || (before === 0x0f && opcode >= 0x80 && opcode < 0x90);
}
