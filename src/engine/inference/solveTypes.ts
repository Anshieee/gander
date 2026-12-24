import type { DebugVariable } from "../../loaders/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { ValueFlow } from "./followValues.ts";
import type { Node } from "./node.ts";
import { isRecord, nameOfType, type Part, partAt, pointedBy, shapeOfTyped, sizeOfTyped, textOf, type Typed, type Width } from "./typed.ts";
import type { LocalVariables } from "./variables.ts";

/** Each round gives a type to the values that depend on the ones of the round before. Long chains are rare. */
const MAX_ROUNDS = 30;
const POINTER_SIZE = 8;

/** Gives a type to the values of a function: what the program and its calls say, and what follows from that. */
export function solveTypes(open: OpenImage, flow: ValueFlow, variables: LocalVariables): void {
  const { nodes, stackAddresses } = flow;
  nameValues(open, flow, variables);
  const all = [...nodes, ...stackAddresses.values()];
  for (const node of all) {
    node.type = node.declared ?? chooseClaim(node.claims);
    node.target = targetOf(open, node, variables) ?? (node.type && pointedBy(node.type));
  }
  for (let round = 0; round < MAX_ROUNDS; round++) {
    // All the new types come from the ones of the round before, so the order of the values does not matter.
    const found = all.flatMap((node) => {
      const type = node.type ?? typeOf(open, node, stackAddresses);
      const target = node.target ?? (type && pointedBy(type)) ?? derivedTarget(node);
      return type === node.type && target === node.target ? [] : [{ node, type, target }];
    });
    if (found.length === 0) return;
    for (const { node, type, target } of found) Object.assign(node, { type, target });
  }
}

/** Takes the names and types of the variables that the debug information puts where the values are. */
function nameValues({ debug: { types } }: OpenImage, { nodes, steps }: ValueFlow, variables: LocalVariables): void {
  const name = (node: Node, variable: DebugVariable | null) => {
    if (!variable || node.name !== null) return;
    node.name = variable.name;
    node.declared = variable.type === null ? null : { types, id: variable.type };
  };
  for (const [address, { instruction: { access, operation }, base }] of steps) {
    const register = access?.base ?? (operation.kind === "address" ? operation.of.base : null);
    if (base && register !== null) name(base, variables.inRegister(register, address));
  }
  for (const node of nodes) {
    const found = node.slot === null ? null : variables.onStack(node.slot);
    if (found?.start === node.slot) name(node, found.variable);
  }
}

/** The claim that says the most: a pointer to a record, and then any other pointer. `void *` says nothing. */
function chooseClaim(claims: readonly Typed[]): Typed | null {
  const pointers = claims.filter((claim) => pointedBy(claim) !== null);
  return pointers.find((claim) => isRecord(shapeOfTyped(pointedBy(claim)!))) ?? pointers[0] ?? claims.find((claim) => shapeOfTyped(claim)?.kind !== "pointer") ?? null;
}

/** What is at an address that the code computes itself. */
function targetOf(open: OpenImage, { source }: Node, variables: LocalVariables): Typed | null {
  if (source.kind === "stackAddress") return variables.onStack(source.offset)?.type ?? null;
  return source.kind === "globalAddress" ? globalPart(open, source.at, "address")?.type ?? null : null;
}

function typeOf(open: OpenImage, { source }: Node, stackAddresses: ReadonlyMap<number, Node>): Typed | null {
  switch (source.kind) {
    case "unknown": case "stackAddress": case "globalAddress": return null;
    case "global": return globalPart(open, source.at, source.width)?.type ?? null;
    case "stackSlot": return stackPart(stackAddresses, source.offset, POINTER_SIZE)?.type ?? null;
    case "load": return pointedPart(source.base, source.offset, source.scaled, source.width)?.type ?? null;
    // The address of an element of an array has the type of the array.
    case "address": return source.scaled !== null && source.offset === 0 && isWholeStep(source.base.target, source.scaled) ? source.base.type : null;
    case "oneOf": {
      const types = [...source.values].flatMap(({ type }) => type ?? []);
      return types.length > 0 && types.every((type) => textOf(type) === textOf(types[0]!)) ? types[0]! : null;
    }
  }
}

function derivedTarget({ source }: Node): Typed | null {
  return source.kind === "address" ? pointedPart(source.base, source.offset, source.scaled, "address")?.type ?? null : null;
}

/** The part of a record that an operand means, from the value of its base register. */
export function pointedPart({ target }: Node, offset: number, scaled: number | null, width: Width): Part | null {
  if (!target || !isWholeStep(target, scaled)) return null;
  const size = sizeOfTyped(target);
  // A pointer to a number or to another pointer is often the start of an array, as `argv` is.
  if (offset === 0 || !size || offset % size !== 0 || scaled !== null || isRecord(shapeOfTyped(target))) return partAt(target, offset, width);
  const part = partAt(target, 0, width);
  return part && { ...part, path: `[${offset / size}]${part.path}` };
}

/** The program goes over whole elements, so the offset counts from the start of one. */
const isWholeStep = (target: Typed | null, scaled: number | null) => scaled === null || (target !== null && sizeOfTyped(target) === scaled);

/** The part of a variable that is always at the same address, with its name. */
export function globalPart({ variables, debug: { types } }: OpenImage, at: bigint, width: Width): Part | null {
  const variable = variables.at(at as never);
  const part = variable && partAt({ types, id: variable.type }, Number(at - variable.address), width);
  return part && { ...part, path: `${variable.name ?? ""}${part.path}` };
}

/**
 * The part of a record on the stack whose address the code gives to a function, which says what it is.
 * null: also when two calls say different things, because the compiler uses the same place for two variables.
 */
export function stackPart(stackAddresses: ReadonlyMap<number, Node>, offset: number, width: Width): (Part & { of: Typed }) | null {
  let best = -Infinity;
  let parts: (Part & { of: Typed })[] = [];
  for (const [start, { claims }] of stackAddresses) {
    if (start > offset || start < best) continue;
    const found = claims.flatMap((claim) => {
      const of = pointedBy(claim);
      const part = of && partAt(of, offset - start, width);
      return part ? { ...part, of } : [];
    });
    if (found.length > 0) [best, parts] = [start, found];
  }
  const [first] = parts;
  return first && parts.every(({ of }) => nameOfType(of) === nameOfType(first.of)) ? first : null;
}
