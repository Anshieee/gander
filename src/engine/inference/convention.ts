import type { Register } from "../../decoder/index.ts";
import type { Place } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { Signature } from "../signatures/signatures.ts";
import { GO_REGISTERS, GO_STACK } from "./goConvention.ts";
import { registerOf } from "./variables.ts";
import { isRecord, MAX_DEPTH, shapeOfTyped, sizeOfTyped, type Typed } from "./typed.ts";

/** On the stack, the bytes from where `rsp` is before the call. */
export type ArgumentPlace = { register: Register } | { stack: number };

/** An argument, a result, or a part of one that has a register of its own. */
export interface Placed { place: ArgumentPlace; name: string | null; type: Typed | null }

/** `vector`: the number of an xmm register. */
export type AnyPlaced = Omit<Placed, "place"> & { place: ArgumentPlace | { vector: number } };

/** Where a function takes its arguments and leaves its result. */
export interface Convention {
  language: "C" | "Go";
  /** The registers of the first arguments, in order. */
  arguments: readonly Register[];
  /** null: no register has it. */
  result: Register | null;
  /** The registers that a function may change without giving them back. */
  changedByCalls: readonly Register[];
  /** How many arguments can be in vector registers, from xmm0. */
  floatArguments: number;
  /** The arguments that are in general registers or on the stack. The ones in vector registers are left out. */
  argumentsOf(signature: Signature): Placed[];
  /** The results that are in general registers. */
  resultsOf(signature: Signature): Placed[];
  /** All the results that have a known place. The stack counts from the end of the arguments that are there. */
  allResultsOf(signature: Signature): AnyPlaced[];
}

/** xmm0 to xmm7. */
const FLOAT_REGISTERS = 8;

/** What C and C++ do on Linux: rdi, rsi, rdx, rcx, r8 and r9. A call can change these, rax, r10 and r11. */
const C: Convention = {
  language: "C", floatArguments: FLOAT_REGISTERS,
  arguments: [7, 6, 2, 1, 8, 9], result: 0, changedByCalls: [0, 1, 2, 6, 7, 8, 9, 10, 11], argumentsOf,
  resultsOf: ({ function: { returns }, types }) => (returns === null ? [] : [{ place: { register: 0 }, name: null, type: { types, id: returns } }]),
  allResultsOf: ({ function: { returns }, types }) => {
    if (returns === null) return [];
    const type = { types, id: returns };
    const shape = shapeOfTyped(type);
    const isFloat = hasFloat(type);
    const isWide = (sizeOfTyped(type) ?? 0) > WORD;
    // These can be in registers of both kinds, or in others: `long double`, a complex number, and a record with a float.
    if (shape?.kind === "number" ? shape.format === "other" || (isFloat && isWide) : isFloat) return [];
    if (isWide) return [{ place: { register: 0 }, name: "rax", type: null }, { place: { register: 2 }, name: "rdx", type: null }];
    return [{ place: isFloat ? { vector: 0 } : { register: 0 }, name: null, type }];
  },
};

const CONVENTIONS = { goRegisters: GO_REGISTERS, goStack: GO_STACK };

/** `start`: null for a function of another file. */
export function conventionAt({ image }: Pick<OpenImage, "image">, start: Address | null): Convention {
  const other = start === null ? undefined : image.conventions.get(start);
  return other ? CONVENTIONS[other] : C;
}

const WORD = 8;

export function argumentsOf(signature: Signature): Placed[] {
  const { origin, function: { parameters, ranges: [code] }, types } = signature;
  if (origin !== "debugInfo") return inOrder(signature);
  // The debug information says where each one is when the function starts. The compiler can change the order for a static function.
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
export function inOrder({ function: { parameters, returns }, types }: Signature): Placed[] {
  const free = [...C.arguments];
  let freeFloats = FLOAT_REGISTERS;
  let used = 0;
  if (returns !== null && isInMemory({ types, id: returns })) free.shift(); // where to write the result
  const found: Placed[] = [];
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
