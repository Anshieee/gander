import type { Register } from "../../decoder/index.ts";
import type { Signature } from "../signatures/signatures.ts";
import { registerOf } from "./variables.ts";
import { isRecord, MAX_DEPTH, shapeOfTyped, sizeOfTyped, type Typed } from "./typed.ts";

/** rdi, rsi, rdx, rcx, r8 and r9: the registers of the first arguments on Linux. */
export const ARGUMENTS: readonly Register[] = [7, 6, 2, 1, 8, 9];
export const RESULT: Register = 0;
/** The registers that a called function may change: rax, rcx, rdx, rsi, rdi and r8 to r11. */
export const CHANGED_BY_CALLS: readonly Register[] = [0, 1, 2, 6, 7, 8, 9, 10, 11];

export interface Argument { register: Register; name: string | null; type: Typed | null }

/** The arguments of a function that are in general registers. The ones on the stack and in vector registers are left out. */
export function argumentsOf(signature: Signature): Argument[] {
  const { origin, function: { parameters, ranges: [code] }, types } = signature;
  if (origin !== "debugInfo") return inOrder(signature);
  // The debug information says where each one is when the function starts. Go, for example, has an order of its own.
  const places = parameters.map(({ places }) => places.find(({ range }) => !range || range.start === code!.start)?.place);
  if (places.some((place) => place?.kind === "register")) {
    return parameters.flatMap(({ name, type: id }, i) => {
      const place = places[i];
      const register = place?.kind === "register" ? registerOf(place.register) : null;
      return register === null ? [] : [{ register, name, type: id === null ? null : { types, id } }];
    });
  }
  // Code that is not optimized starts by copying them from the registers to its own part of the stack.
  const areCopied = places.every((place) => place?.kind === "memory" || (place?.kind === "callFrame" && place.offset < 0n));
  return areCopied ? inOrder(signature) : [];
}

/** What C and C++ do on Linux. */
export function inOrder({ function: { parameters, returns }, types }: Signature): Argument[] {
  const free = [...ARGUMENTS];
  if (returns !== null && isInMemory({ types, id: returns })) free.shift(); // where to write the result
  const found: Argument[] = [];
  for (const { name, type: id } of parameters) {
    const type = id === null ? null : { types, id };
    const shape = type && shapeOfTyped(type);
    if (type && isInMemory(type)) continue;
    if (type && hasFloat(type)) {
      if (shape?.kind === "number") continue;
      break; // a small record with one can be in registers of both kinds, so the next arguments are not known
    }
    const register = free.shift();
    if (register === undefined) break;
    found.push({ register, name, type });
    if (isRecord(shape) && sizeOfTyped(type!)! > 8) free.shift();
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
