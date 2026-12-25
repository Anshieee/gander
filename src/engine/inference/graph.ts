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
  /** The blocks whose last call can throw to this one. */
  throwing: number[];
}

/**
 * The blocks of a function in the order of `findBlocks`, and how the program goes from one to another. Here a block also ends
 * after a call that can throw, because its landing pad starts with what the registers have at that call.
 */
export function readGraph(code: Code, functions: Functions, entry: CodeFunction): GraphBlock[] {
  const instructions = [...readFunction(code, entry)].flatMap((piece) =>
    piece.kind !== "instruction" ? [] : [{ address: code.addressOf(piece.instruction.offset), instruction: piece.instruction }]);
  let at = 0;
  const pads = landingPads(entry, instructions);
  const blocks: GraphBlock[] = [];
  for (const { instructions: count } of findBlocks(code, entry)) {
    for (const end = at + count; at < end;) {
      const start = at;
      while (at < end - 1 && !pads.has(instructions[at]!.address)) at++;
      blocks.push({ first: instructions[start]!.address, instructions: instructions.slice(start, ++at), before: [], throwing: [] });
    }
  }

  const byAddress = new Map(blocks.map(({ first }, i) => [first, i]));
  const switches = new Map(entry.switches.map(({ from, targets }) => [from, targets]));
  const lastCalls = new Set(entry.calls.filter((call) => functions.endsAt(entry.address, call)).map(({ from }) => from));
  blocks.forEach((block, i) => {
    const { address, instruction: { flow, size } } = block.instructions.at(-1)!;
    const next = flow.kind === "next" || (flow.kind === "call" && !lastCalls.has(address)) || flow.kind === "conditionalJump" ? [address + BigInt(size)] : [];
    const jumps = (flow.kind === "jump" || flow.kind === "conditionalJump") && flow.to !== null ? [flow.to] : switches.get(address) ?? [];
    for (const to of new Set([...next, ...jumps])) {
      const target = byAddress.get(to as Address);
      if (target !== undefined) blocks[target]!.before.push(i);
    }
    const pad = byAddress.get(pads.get(address)!);
    if (pad !== undefined) blocks[pad]!.throwing.push(i);
  });
  return blocks;
}

/** Where each call that can throw goes on. */
function landingPads({ guarded }: CodeFunction, instructions: GraphBlock["instructions"]): Map<Address, Address> {
  const pads = new Map<Address, Address>();
  let i = 0;
  for (const { address, instruction } of guarded.length > 0 ? instructions.toSorted((a, b) => (a.address < b.address ? -1 : 1)) : []) {
    while (i < guarded.length && address >= guarded[i]!.start + guarded[i]!.size) i++;
    if (i < guarded.length && address >= guarded[i]!.start && instruction.flow.kind === "call") pads.set(address, guarded[i]!.landingPad);
  }
  return pads;
}

/**
 * The blocks in an order where each one comes after the ones that go to it, except in a loop. The order of the
 * addresses does not do it: compilers often put the body of a loop before the code that goes to the loop.
 */
export function inOrderOfRun(blocks: readonly GraphBlock[], start: Address): number[] {
  const after = blocks.map((): number[] => []);
  blocks.forEach(({ before, throwing }, i) => [...before, ...throwing].forEach((block) => after[block]!.push(i)));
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
  // The start of the function is the last one here, and so the first one of the answer. Nothing goes to code that another function jumps to.
  blocks.forEach(({ before, throwing }, i) => { if (before.length + throwing.length === 0 && i !== first) visit(i); });
  if (first >= 0) visit(first); // a damaged file can have a function whose first bytes are no instruction
  const reached = ended.reverse();
  return [...reached, ...blocks.keys().filter((i) => !seen.has(i))];
}
