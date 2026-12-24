import type { TypeId } from "../../loaders/index.ts";
import type { Signature } from "../signatures/signatures.ts";
import { isInMemory } from "../inference/convention.ts";
import { isRecord, shapeOfTyped } from "../inference/typed.ts";
import type { Argument } from "./argument.ts";
import { integerBytes } from "../run/integers.ts";

/** The registers of the first arguments of C on Linux. */
const INTEGERS = ["rdi", "rsi", "rdx", "rcx", "r8", "r9"];
const FLOATS = 8;

/** Where a call puts its arguments. Each entry of `stack` has 8 bytes. */
export interface Call { registers: Map<string, Uint8Array>; stack: bigint[] }

/** Puts the arguments where C does on Linux. `addressOf`: the address that the function gets for an argument that is in memory. */
export function prepareCall(signature: Signature | null, given: readonly Argument[], addressOf: (index: number) => bigint): Call | { problem: string } {
  const parameters = signature?.function.parameters;
  if (signature && given.length < parameters!.length) {
    return { problem: `it needs ${parameters!.length} arguments: ${parameters!.map(({ name }, i) => name ?? `argument ${i + 1}`).join(", ")}` };
  }
  const shapeOf = (id: TypeId | null | undefined) => (id == null ? null : shapeOfTyped({ types: signature!.types, id }));
  if (parameters?.some(({ type }) => isRecord(shapeOf(type)))) return { problem: "it takes a struct that is not behind a pointer, and gander cannot give one yet" };
  const returns = signature?.function.returns;
  if (returns != null && isInMemory({ types: signature!.types, id: returns })) return { problem: "it returns a struct that does not fit in registers, and gander cannot take one yet" };

  const registers = new Map<string, Uint8Array>();
  const stack: bigint[] = [];
  let [integers, floats] = [0, 0];
  for (const [i, argument] of given.entries()) {
    const shape = shapeOf(parameters?.[i]?.type);
    const takesFloat = shape?.kind === "number" ? shape.format === "float" : argument.kind === "float";
    if (takesFloat) {
      if (argument.kind !== "float" && argument.kind !== "integer") return { problem: `the argument ${i + 1} is a number` };
      const bytes = floatBytes(Number(argument.value), shape?.kind === "number" ? Number(shape.size) : 8);
      if (floats < FLOATS) registers.set(`xmm${floats++}`, bytes);
      else stack.push(new DataView(bytes.buffer).getBigUint64(0, true));
      continue;
    }
    if (argument.kind === "float") return { problem: `the argument ${i + 1} cannot have a fraction` };
    const value = argument.kind === "integer" ? argument.value : addressOf(i);
    if (integers < INTEGERS.length) registers.set(INTEGERS[integers++]!, integerBytes(value));
    else stack.push(value);
  }
  registers.set("rax", integerBytes(BigInt(floats))); // a function like printf reads how many there are
  return { registers, stack };
}

function floatBytes(value: number, size: number): Uint8Array {
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  if (size === 4) view.setFloat32(0, value, true);
  else view.setFloat64(0, value, true);
  return bytes;
}
