import type { Address } from "../../shared/index.ts";
import { type Node, offsetOf } from "./node.ts";
import { RBP, RSP } from "./state.ts";
import type { Step } from "./valueFlow.ts";

/** The places of the stack that something other than a plain store can write, so what the code stored there before says nothing sure. */
export interface SharedStack {
  /** Another function or an index can write from this offset on, because the code takes the address of something there. */
  from: number;
  /** The code changes these itself, as in `add qword ptr [rbp - 8], 8`. */
  changed: readonly { start: number; end: number }[];
}

export function findSharedStack(steps: ReadonlyMap<Address, Step>): SharedStack {
  let from = Infinity;
  const changed: { start: number; end: number }[] = [];
  const take = (node: Node | null, distance = 0n) => {
    const offset = node && offsetOf(node);
    if (offset !== null) from = Math.min(from, offset + Number(distance));
  };
  for (const { instruction: { operation, access, writesMemory, flow }, base, index, stack, frame } of steps.values()) {
    if (operation.kind === "address" && operation.to !== RSP && operation.to !== RBP) take(base, operation.of.displacement);
    if (operation.kind === "copy" && operation.to !== RSP && operation.to !== RBP) take(operation.from === RSP ? stack : operation.from === RBP ? frame : null);
    if (!access || !writesMemory || flow.kind !== "next") continue;
    const start = base && offsetOf(base);
    if (start === null) continue;
    if (index) take(base, access.displacement);
    else if (operation.kind !== "store" || operation.width !== 8) changed.push({ start: start + Number(access.displacement), end: start + Number(access.displacement) + access.width });
  }
  return { from, changed };
}

/** Something else can write a place of 8 bytes. */
export const isShared = ({ from, changed }: SharedStack, offset: number) => offset + 8 > from || changed.some(({ start, end }) => offset < end && start < offset + 8);
