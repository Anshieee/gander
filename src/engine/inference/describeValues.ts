import { type Address, address as toAddress } from "../../shared/index.ts";
import type { CodeFunction } from "../discovery/function.ts";
import type { OpenImage } from "../openImage.ts";
import { followValues, offsetOf, type Step } from "./followValues.ts";
import type { Node } from "./node.ts";
import { globalPart, pointedPart, solveTypes, stackPart } from "./solveTypes.ts";
import { isRecord, nameOfType, shapeOfTyped } from "./typed.ts";
import { LocalVariables } from "./variables.ts";

/** What an instruction means in the source, as far as the types say it. */
export interface Meaning {
  /** What it reads, writes or takes the address of, such as `it->ai_family`. */
  operand: string | null;
  /** The parameter that it prepares for the next call. */
  argument: string | null;
  /** Another function, whose declaration by the user or an agent gave the type of the operand. */
  from: Address | null;
}

/** In bytes. A function with more code has no meanings, because the screen would wait half a second or more. */
const MAX_CODE = 100_000;

/** Finds what the instructions of a function mean, by address. The ones that say nothing are left out. */
export function describeValues(open: OpenImage, entry: CodeFunction): ReadonlyMap<Address, Meaning> {
  const meanings = new Map<Address, Meaning>();
  if (entry.ranges.reduce((sum, { size }) => sum + size, 0) > MAX_CODE) return meanings;
  const flow = followValues(open, entry);
  const variables = new LocalVariables(open.debugFunctions.get(entry.address), open.debug.types, flow.frame);
  solveTypes(open, flow, variables, open.declarations.spread?.hints(entry, flow));

  for (const [at, step] of flow.steps) {
    const operand = describeOperand(open, step, at, flow.stackAddresses, variables);
    if (operand === null) continue;
    const { origin } = operand.provenance ?? {};
    meanings.set(at, { operand: operand.text, argument: null, from: origin && "at" in origin && origin.at !== entry.address ? origin.at : null });
  }
  for (const { arguments: all } of flow.steps.values()) {
    for (const { name, writtenBy } of all) {
      if (name !== null && writtenBy !== null) meanings.set(writtenBy, { operand: null, from: null, ...meanings.get(writtenBy), argument: name });
    }
  }
  return meanings;
}

interface OperandText extends Pick<Node, "provenance"> { text: string }

function describeOperand(open: OpenImage, { instruction: { access, operation }, base }: Step, at: Address, stackAddresses: ReadonlyMap<number, Node>, variables: LocalVariables): OperandText | null {
  const place = access ?? (operation.kind === "address" ? { ...operation.of, width: "address" as const } : null);
  if (!base || !place) return null;
  const { index, scale, width } = place;
  const offset = Number(place.displacement);
  const start = offsetOf(base);
  const mark = access ? "" : "&";
  if (start !== null) {
    if (index !== null) return null;
    const known = variables.onStack(start + offset, at, width);
    if (known) return { text: `${mark}${known.variable.name ?? ""}${known.path}`, provenance: null };
    const part = stackPart(stackAddresses, start + offset, width);
    return part && part.path !== "" ? { text: `${mark}${nameOfType(part.of)}${part.path}`, provenance: part.provenance } : null;
  }
  const part = pointedPart(base, offset, index === null ? null : scale, width);
  if (!part) return null;
  // `lea rax, [rbx]` and `add rbx, 8` of a number say nothing about a member.
  if (!access && part.path === "") return null;
  const pointer = nameOfPointer(open, base);
  return pointer && { text: textThrough(pointer, part.path, mark, index !== null), provenance: base.provenance };
}

function textThrough(pointer: { text: string; isObject: boolean }, path: string, mark: string, hasIndex: boolean): string {
  if (hasIndex) return `${mark}${pointer.text}[...]${path}`;
  if (pointer.isObject) return `${mark}${pointer.text}${path}`;
  if (path === "") return `${mark}*${pointer.text}`;
  return path.startsWith(".") ? `${mark}${pointer.text}->${path.slice(1)}` : `${mark}${pointer.text}${path}`;
}

/** `isObject`: the text is what is at the address, and not the pointer. null: "a pointer to int" would not help. */
function nameOfPointer(open: OpenImage, { source, name, target }: Node): { text: string; isObject: boolean } | null {
  if (name !== null) return { text: name, isObject: false };
  if (source.kind === "globalAddress") return { text: globalPart(open, source.at, "address")?.path ?? "", isObject: true };
  if (source.kind === "global") {
    const found = globalPart(open, toAddress(source.at), source.width);
    if (found) return { text: found.path, isObject: false };
  }
  return isRecord(shapeOfTyped(target!)) ? { text: nameOfType(target!), isObject: false } : null;
}
