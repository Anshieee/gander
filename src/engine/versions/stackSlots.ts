import type { Instruction } from "./pairLines.ts";

const STACK = /\[(rsp|rbp)(?: ([+-]) (0x[0-9a-f]+|\d+))?\]/;

/** The place of the stack that an instruction uses, as a distance from the return address. */
export function slotOf({ text: { operands }, depth, meaning }: Instruction): number | null {
  const [, base, sign, distance = "0"] = STACK.exec(operands) ?? [];
  if (base === undefined) return null;
  if (base === "rsp") return depth === null ? null : (sign === "-" ? -1 : 1) * Number(distance) - depth;
  const [, name] = /^&?var_([0-9a-f]+)/.exec(meaning?.operand ?? "") ?? []; // rbp can also be any other pointer
  return name === undefined ? null : -parseInt(name, 16);
}

export const textWithoutSlot = (row: Instruction) => (slotOf(row) === null ? null : `${row.text.mnemonic} ${row.text.operands.replace(STACK, "[stack]")}`);

/** The places of the stack that are always the same other place in the new version. One line alone says nothing: it can be another element of an array. So two lines must move as much. */
export function movedSlots(places: Int32Array, before: readonly Instruction[], after: readonly Instruction[]): ReadonlyMap<number, number> {
  const [to, from] = [new Map<number, Set<number>>(), new Map<number, Set<number>>()];
  const moves = new Map<number, number>();
  places.forEach((place, index) => {
    const [a, b] = place < 0 ? [null, null] : [slotOf(before[index]!), slotOf(after[place]!)];
    if (a === null || b === null) return;
    to.set(a, (to.get(a) ?? new Set()).add(b));
    from.set(b, (from.get(b) ?? new Set()).add(a));
    moves.set(b - a, (moves.get(b - a) ?? 0) + 1);
  });
  return new Map([...to].flatMap(([slot, [now, ...others]]) => (others.length === 0 && from.get(now!)!.size === 1 && (now === slot || moves.get(now! - slot)! > 1) ? [[slot, now!]] : [])));
}
