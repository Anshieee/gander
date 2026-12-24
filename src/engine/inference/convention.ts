import type { Register } from "../../decoder/index.ts";
import type { Place } from "../../loaders/index.ts";
import type { Signature } from "../signatures/signatures.ts";
import { registerOf } from "./variables.ts";
import { isRecord, MAX_DEPTH, shapeOfTyped, sizeOfTyped, type Typed } from "./typed.ts";

/** rdi, rsi, rdx, rcx, r8 and r9: the registers of the first arguments on Linux. */
export const ARGUMENTS: readonly Register[] = [7, 6, 2, 1, 8, 9];
export const RESULT: Register = 0;
/** The registers that a called function may change: rax, rcx, rdx, rsi, rdi and r8 to r11. */
export const CHANGED_BY_CALLS: readonly Register[] = [0, 1, 2, 6, 7, 8, 9, 10, 11];

/** On the stack, the bytes from where `rsp` is before the call. */
export type ArgumentPlace = { register: Register } | { stack: number };

export interface Argument { place: ArgumentPlace; name: string | null; type: Typed | null }

const WORD = 8;
/** xmm0 to xmm7. */
const FLOAT_REGISTERS = 8;

/** The arguments of a function that are in general registers or on the stack. The ones in vector registers are left out. */
export function argumentsOf(signature: Signature): Argument[] {
  const { origin, function: { parameters, ranges: [code] }, types } = signature;
  if (origin !== "debugInfo") return inOrder(signature);
  // The debug information says where each one is when the function starts. Go, for example, has an order of its own.
  const places = parameters.map(({ places }) => places.find(({ range }) => !range || range.start === code!.start)?.place);
  // Code that is not optimized starts by copying the registers to its own part of the stack, so their places do not say where they were.
  if (places.every((place) => place?.kind === "memory" || place?.kind === "callFrame") && !places.every(isFromCaller)) return inOrder(signature);
  return parameters.flatMap(({ name, type: id }, i) => {
    const place = places[i];
    const register = place?.kind === "register" ? registerOf(place.register) : null;
    const found: ArgumentPlace | null = register !== null ? { register } : isFromCaller(place) ? { stack: Number(place.offset) } : null;
    return found ? [{ place: found, name, type: id === null ? null : { types, id } }] : [];
  });
}

/** The caller wrote it before the call. */
const isFromCaller = (place: Place | undefined): place is Place & { kind: "callFrame" } => place?.kind === "callFrame" && place.offset >= 0n;

/** What C and C++ do on Linux. */
export function inOrder({ function: { parameters, returns }, types }: Signature): Argument[] {
  const free = [...ARGUMENTS];
  let freeFloats = FLOAT_REGISTERS;
  let used = 0;
  if (returns !== null && isInMemory({ types, id: returns })) free.shift(); // where to write the result
  const found: Argument[] = [];
  for (const { name, type: id } of parameters) {
    const type = id === null ? null : { types, id };
    const shape = type && shapeOfTyped(type);
    const size = (type && sizeOfTyped(type)) ?? WORD;
    const words = Math.ceil(size / WORD);
    const onStack = (align = WORD) => {
      used = Math.ceil(used / align) * align;
      found.push({ place: { stack: used }, name, type });
      used += words * WORD;
    };
    if (type && isInMemory(type)) onStack();
    else if (type && hasFloat(type)) {
      if (shape?.kind !== "number") break; // a small record with one can be in registers of both kinds, so the next arguments are not known
      if (shape.name === "long double") onStack(size);
      else if (freeFloats > 0) freeFloats--;
      else onStack();
    } else if (free.length < words) onStack(); // all of it, and a later argument can still take the last register
    else {
      found.push({ place: { register: free[0]! }, name, type });
      free.splice(0, words);
    }
  }
  return found;
}

/** It goes on the stack and not in registers. For a result, the caller says where to write it. */
export const isInMemory = (type: Typed) => isRecord(shapeOfTyped(type)) && (sizeOfTyped(type) ?? 0) > 16;

/** Also in a part of a record. A damaged file can have a record inside itself. */
function hasFloat(type: Typed, depth = 0): boolean {
  const shape = shapeOfTyped(type);
  if (shape?.kind === "number") return shape.format === "float";
  const parts = isRecord(shape) ? shape.members.map((member) => member.type) : shape?.kind === "array" ? [shape.of] : [];
  return depth < MAX_DEPTH && parts.some((id) => id !== null && hasFloat({ types: type.types, id }, depth + 1));
}
