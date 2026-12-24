import type { Instruction } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import type { CodeFunction } from "../discovery/function.ts";
import type { Functions } from "../discovery/functions.ts";
import { findBlocks } from "../listing/blocks.ts";
import { readFunction } from "../listing/instructions.ts";
import type { Code } from "../code/code.ts";

export interface GraphBlock {
  first: Address;
  instructions: { address: Address; instruction: Instruction }[];
  /** The blocks that can run before it, by their place in the list. */
  before: number[];
}

/** The blocks of a function in order of address, and how the program goes from one to another. */
export function readGraph(code: Code, functions: Functions, entry: CodeFunction): GraphBlock[] {
  const instructions = [...readFunction(code, entry)].flatMap((piece) =>
    piece.kind === "gap" ? [] : [{ address: code.addressOf(piece.instruction.offset), instruction: piece.instruction }]);
  let at = 0;
  const blocks = findBlocks(code, entry).map(({ first, instructions: count }): GraphBlock => {
    const block = { first, instructions: instructions.slice(at, at + count), before: [] };
    at += count;
    return block;
  });

  const byAddress = new Map(blocks.map(({ first }, i) => [first, i]));
  const switches = new Map(entry.switches.map(({ from, targets }) => [from, targets]));
  const lastCalls = new Set(entry.calls.filter(({ to }) => functions.neverReturns(to)).map(({ from }) => from));
  blocks.forEach((block, i) => {
    const { address, instruction: { flow, size } } = block.instructions.at(-1)!;
    const next = flow.kind === "next" || (flow.kind === "call" && !lastCalls.has(address)) || flow.kind === "conditionalJump" ? [address + BigInt(size)] : [];
    const jumps = (flow.kind === "jump" || flow.kind === "conditionalJump") && flow.to !== null ? [flow.to] : switches.get(address) ?? [];
    for (const to of new Set([...next, ...jumps])) {
      const target = byAddress.get(to as Address);
      if (target !== undefined) blocks[target]!.before.push(i);
    }
  });
  return blocks;
}
