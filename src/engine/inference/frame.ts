import type { Operand, Register } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import { type Node, offsetOf } from "./node.ts";
import { stackPart } from "./solveTypes.ts";
import { RBP, RSP } from "./state.ts";
import { isRecord, shapeOfTyped, sizeOfTyped, textOf, type Typed, type Width } from "./typed.ts";
import type { ValueFlow } from "./valueFlow.ts";
import { type LocalVariables, nameOfRegister } from "./variables.ts";

/** A place of the stack that a function uses. */
export interface FramePlace {
  /** From `rsp` at the start of the function, where the return address is. */
  offset: number;
  name: string;
  /** null: not known. */
  type: string | null;
  /** The size of the type, or the most bytes that one instruction uses. null: the code only takes the address. */
  size: number | null;
  /** The bytes until the next place that the code uses. What writes more goes over that one. null: it is the last place. */
  room: number | null;
  /** The instructions with it, in order. The ones that only keep a register of the caller are left out. */
  uses: readonly Address[];
}

/** As in Binary Ninja, and in Ghidra with other letters: the number does not depend on `rbp`, which many functions do not use for the frame. */
export function nameOfPlace(offset: number, saved: ReadonlyMap<number, Register>): string {
  const register = saved.get(offset);
  if (register !== undefined) return `saved_${nameOfRegister(register)}`;
  if (offset === 0) return "return_address";
  return offset < 0 ? `var_${(-offset).toString(16)}` : `arg_${offset.toString(16)}`;
}

/** The places in order of address, so what goes over the end of one writes the next. */
export function describeFrame({ claimedPlaces, saved, start }: ValueFlow, operands: ReadonlyMap<Address, UsedOperand>, variables: LocalVariables): FramePlace[] {
  const found = new Map<string, Omit<FramePlace, "room" | "uses"> & { uses: Address[] }>();
  const add = (offset: number, name: string, type: Typed | null, size: number | null, use?: Address) => {
    const key = `${offset} ${name}`;
    let place = found.get(key);
    if (!place) found.set(key, place = { offset, name, type: type && textOf(type), size: null, uses: [] });
    if (size !== null && size > (place.size ?? 0)) place.size = size;
    if (use !== undefined) place.uses.push(use);
  };
  // A part of a function that the compiler put in another place does not have the return address under its `rsp`.
  if (start[RSP] && offsetOf(start[RSP]) === 0) add(0, nameOfPlace(0, saved), null, 8);
  for (const offset of saved.keys()) add(offset, nameOfPlace(offset, saved), null, 8);
  for (const [at, { value, index, displacement, width }] of operands) {
    const from = offsetOf(value);
    if (from === null || index !== null) continue;
    const offset = from + Number(displacement);
    const used = width === "address" ? null : width;
    const known = variables.onStack(offset, at, width);
    const part = known ? null : stackPart(claimedPlaces, offset, width);
    if (known) {
      const type = variables.typeOf(known.variable);
      add(known.start, known.variable.name ?? nameOfPlace(known.start, saved), type, type && sizeOfTyped(type), at);
    } else if (part) {
      // A `char *` can go to a whole buffer, so only a record says its size.
      add(part.start, nameOfPlace(part.start, saved), part.of, isRecord(shapeOfTyped(part.of)) ? sizeOfTyped(part.of) : used, at);
    } else add(offset, nameOfPlace(offset, saved), null, used, at);
  }
  const places = [...found.values()].sort((a, b) => a.offset - b.offset);
  const starts = [...new Set(places.map(({ offset }) => offset))];
  const roomAt = new Map(starts.map((start, i) => [start, i + 1 < starts.length ? starts[i + 1]! - start : null]));
  return places.map((place) => ({ ...place, room: roomAt.get(place.offset)!, uses: place.uses.toSorted((a, b) => (a < b ? -1 : 1)) }));
}

/** What an instruction reads, writes or takes the address of. `value`: the one of its base register. */
export type UsedOperand = Operand & { width: Width; value: Node };

export function operandsOf({ steps }: ValueFlow): Map<Address, UsedOperand> {
  // With `alloca`, a register can keep `rsp` only to put it back.
  const putsBack = steps.values().some(({ instruction: { operation } }) => operation.kind === "copy" && operation.to === RSP && operation.from !== RBP);
  const found = new Map<Address, UsedOperand>();
  for (const [at, { instruction: { access, operation }, base, stack }] of steps) {
    if (base && access) found.set(at, { ...access, value: base });
    // To move `rsp` with `lea` uses nothing.
    else if (base && operation.kind === "address" && operation.to !== RSP) found.set(at, { ...operation.of, width: "address", value: base });
    // `mov rdi, rsp` takes the address of the place at the top of the stack.
    else if (operation.kind === "copy" && operation.from === RSP && operation.to !== RBP && !putsBack) found.set(at, { base: RSP, index: null, scale: 1, displacement: 0n, width: "address", value: stack });
  }
  return found;
}
