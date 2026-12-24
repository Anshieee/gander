import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { DiscoveredFunction } from "../discovery/function.ts";
import { readFunction } from "./instructions.ts";

/** Instructions that always run one after the other. A call does not end a block, because it comes back. */
export interface Block {
  /** The address of its first instruction. */
  first: Address;
  /** The address of its last instruction. */
  last: Address;
  instructions: number;
}

/**
 * The blocks of a function, in order of address, with the ones of its parts at the end. A block starts where the function can be entered, where
 * a jump or a case of a switch goes, and after an instruction that can go somewhere else.
 */
export function findBlocks(code: Code, entry: DiscoveredFunction): Block[] {
  const pieces = [...readFunction(code, entry)];
  const starts = new Set<Address>(entry.kind === "code" ? [...entry.otherEntries, ...entry.switches.flatMap(({ targets }) => targets)] : []);
  for (const piece of pieces) {
    if (piece.kind !== "instruction") continue;
    const { flow } = piece.instruction;
    if ((flow.kind === "jump" || flow.kind === "conditionalJump") && flow.to !== null) starts.add(flow.to);
  }

  const blocks: Block[] = [];
  let current: Block | null = null;
  for (const piece of pieces) {
    if (piece.kind !== "instruction") {
      current = null;
      continue;
    }
    const { offset, flow } = piece.instruction;
    const address = code.addressOf(offset);
    if (!current || starts.has(address)) blocks.push(current = { first: address, last: address, instructions: 0 });
    current.last = address;
    current.instructions++;
    if (flow.kind !== "next" && flow.kind !== "call") current = null;
  }
  return blocks;
}
