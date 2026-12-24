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

/**
 * The blocks in an order where each one comes after the ones that go to it, except in a loop. The order of the
 * addresses does not do it: compilers often put the body of a loop before the code that goes to the loop.
 */
export function inOrderOfRun(blocks: readonly GraphBlock[], start: Address): number[] {
  const after = blocks.map((): number[] => []);
  blocks.forEach(({ before }, i) => before.forEach((block) => after[block]!.push(i)));
  const seen = new Set<number>();
  const ended: number[] = [];
  const visit = (root: number) => {
    if (seen.has(root)) return;
    seen.add(root);
    const open = [{ block: root, left: [...after[root]!] }];
    for (let last = open.at(-1); last; last = open.at(-1)) {
      const next = last.left.pop();
      if (next === undefined) ended.push(open.pop()!.block);
      else if (!seen.has(next)) {
        seen.add(next);
        open.push({ block: next, left: [...after[next]!] });
      }
    }
  };
  const first = blocks.findIndex((block) => block.first === start);
  // The start of the function is the last one here, and so the first one of the answer. Nothing goes to the code after an exception.
  blocks.forEach(({ before }, i) => { if (before.length === 0 && i !== first) visit(i); });
  if (first >= 0) visit(first); // a damaged file can have a function whose first bytes are no instruction
  const reached = ended.reverse();
  return [...reached, ...blocks.keys().filter((i) => !seen.has(i))];
}
