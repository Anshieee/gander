import type { Instruction } from "../../decoder/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";
import { findJumpTable, type JumpTable, readTargets } from "./jumpTable.ts";
import { PathValues } from "./values.ts";

export interface Walk {
  /** Reached instructions, merged into ranges, in order. */
  ranges: { start: number; end: number }[];
  /** The `otherEntries` of its surroundings. */
  otherEntries: readonly number[];
  /** Calls, and jumps that leave the function. `to` is null when the program computes it. */
  exits: { kind: "call" | "jump"; from: number; to: Address | null; slot: Address | null }[];
  switches: { from: number; table: JumpTable; targets: Address[] }[];
  computedJumps: number[];
  /** Data that the code points to. */
  data: Address[];
  /** Code whose address the code computes, as when it gives a function to another one. */
  codeReferences: number[];
  /** The jump tables without an exact size, and the data that ended each one. undefined: it was too early to say. */
  openTables: { table: Address; end: Address | null | undefined }[];
  invalid: number[];
}

/** What the walk of one function needs to know about the rest of the image. */
export interface Surroundings {
  code: Code;
  memory: Memory;
  fixedAddress: boolean;
  /** Other places where the function can run: after an exception, or after a jump from outside. */
  otherEntries: readonly number[];
  /** The function owns the positions before this one, where the next function starts. */
  limit: number;
  /** The first data after a table that something else points to. null: it is too early to say. */
  dataAfter: ((table: Address) => Address | null) | null;
  /** The program does not come back from this call. */
  endsAt(call: Instruction): boolean;
}

/** Follows the code of one function from its start. */
export function walkFunction(start: number, { code, memory, fixedAddress, otherEntries, limit, dataAfter, endsAt }: Surroundings): Walk {
  const walk: Walk = { ranges: [], otherEntries, exits: [], switches: [], computedJumps: [], data: [], codeReferences: [], openTables: [], invalid: [] };
  const reached = new Map<number, number>(); // position -> size
  // Paths can share their values here: each one copies them when it starts.
  const queue = [...otherEntries, start].map((position) => ({ position, values: PathValues.atStart() }));

  const isInside = (position: number | null) => position !== null && position >= start && position < limit;
  const jump = (from: number, to: Address, values: PathValues) => {
    const position = code.positionOf(to);
    if (position === null || !isInside(position)) walk.exits.push({ kind: "jump", from, to, slot: null });
    else if (!reached.has(position)) queue.push({ position, values });
  };

  const codeReference = ({ operation, memory: relative }: Instruction): Address | null => {
    if (operation.kind !== "address") return null;
    if (relative !== null) return code.isData(relative) ? null : relative;
    // A number in the code, which is an address only when the image cannot move.
    const { base, index, displacement } = operation.of;
    if (!fixedAddress || base !== null || index !== null) return null;
    const number = address(BigInt.asUintN(64, displacement));
    return code.looksLikeFunction(number) ? number : null;
  };

  /** The targets of a table, or null when they are not credible. */
  const targetsOf = (table: JumpTable): Address[] | null => {
    if (table.limit.kind === "exact") {
      const targets = [...readTargets(memory, table, null)];
      return targets.every((to) => to !== null && code.positionOf(to) !== null) ? (targets as Address[]) : null;
    }
    const end = dataAfter?.(table.address);
    walk.openTables.push({ table: table.address, end });
    if (end === undefined) return null;
    const targets: Address[] = [];
    for (const to of readTargets(memory, table, end)) {
      if (to === null || !isInside(code.positionOf(to))) break;
      targets.push(to);
    }
    return targets.length > 1 ? targets : null;
  };

  while (queue.length > 0) {
    const { position: first, values: shared } = queue.pop()!;
    if (reached.has(first)) continue;
    const values = shared.fork();
    let position: number | null = first;
    while (position !== null && position < limit && !reached.has(position)) {
      const block = code.block(position);
      position = null;
      for (const instruction of block) {
        const { offset, size, flow, memory: slot } = instruction;
        if (offset >= limit || reached.has(offset)) break;
        if (flow.kind === "invalid") {
          walk.invalid.push(offset);
          break;
        }
        reached.set(offset, size);
        if (slot !== null && code.isData(slot)) walk.data.push(slot);
        const reference = codeReference(instruction);
        if (reference !== null) walk.codeReferences.push(code.positionOf(reference)!);
        if (flow.kind === "conditionalJump" && flow.to !== null) {
          const taken = values.fork();
          taken.choose(instruction, true);
          jump(offset, flow.to, taken);
          values.choose(instruction, false);
        } else if (flow.kind === "call") {
          walk.exits.push({ kind: "call", from: offset, to: flow.to, slot: flow.to === null ? slot : null });
          if (endsAt(instruction)) break;
        } else if (flow.kind === "jump") {
          if (flow.to !== null) jump(offset, flow.to, values.fork());
          else if (slot !== null) walk.exits.push({ kind: "jump", from: offset, to: null, slot });
          else {
            const table = findJumpTable(instruction, values);
            const targets = table && targetsOf(table);
            if (targets) {
              walk.switches.push({ from: offset, table, targets });
              const chosen = values.fork();
              for (const to of new Set(targets)) jump(offset, to, chosen);
            } else walk.computedJumps.push(offset);
          }
        }
        values.apply(instruction);
        // The decoder gives a long block in parts.
        if (instruction === block.at(-1) && (flow.kind === "next" || flow.kind === "call" || flow.kind === "conditionalJump")) position = offset + size;
      }
    }
  }

  for (const [position, size] of [...reached].sort(([a], [b]) => a - b)) {
    const last = walk.ranges.at(-1);
    if (last && position <= last.end) last.end = Math.max(last.end, position + size);
    else walk.ranges.push({ start: position, end: position + size });
  }
  return walk;
}
