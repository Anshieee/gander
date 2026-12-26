import type { Instruction } from "./pairLines.ts";
import { slotOf } from "./stackSlots.ts";

const FIELD = /\[(?!rip\b)([a-z][^\]]*?)(?: ([+-]) (0x[0-9a-f]+|\d+))?\]/;

/** How far from a pointer the instruction reads, writes or points. null: it does not, or it is a place of the stack. */
export function fieldOf(row: Instruction): number | null {
  const [found, , sign, distance = "0"] = FIELD.exec(row.text.operands) ?? [];
  return found === undefined || slotOf(row) !== null ? null : (sign === "-" ? -1 : 1) * Number(distance);
}

export const textWithoutField = (row: Instruction) => (fieldOf(row) === null ? null : `${row.text.mnemonic} ${row.text.operands.replace(FIELD, "[$1 field]")}`);
