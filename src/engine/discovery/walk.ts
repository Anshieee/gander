import type { Instruction } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";

export interface Walk {
  /** Reached instructions, merged into ranges, in order. */
  ranges: { start: number; end: number }[];
  /** Calls, and jumps that leave the function. `to` is null when the program computes it. */
  calls: { from: number; to: Address | null; slot: Address | null }[];
  computedJumps: number[];
  invalid: number[];
}

/**
 * Follows the code of one function from its start. The function owns the positions before
 * `limit`, where the next function starts. `endsAt` says that the program does not come back
 * from a call.
 */
export function walkFunction(code: Code, start: number, limit: number, endsAt: (call: Instruction) => boolean): Walk {
  const walk: Walk = { ranges: [], calls: [], computedJumps: [], invalid: [] };
  const reached = new Map<number, number>(); // position -> size
  const queue = [start];

  /** Continues inside the function. A jump to another place is a call of that function. */
  const jump = (from: number, to: Address | null) => {
    const position = to === null ? null : code.positionOf(to);
    if (position !== null && position >= start && position < limit) queue.push(position);
    else walk.calls.push({ from, to, slot: null });
  };

  while (queue.length > 0) {
    let position: number | null = queue.pop()!;
    while (position !== null && position < limit && !reached.has(position)) {
      const block = code.block(position);
      position = null;
      for (const instruction of block) {
        const { offset, size, flow, memory } = instruction;
        if (offset >= limit || reached.has(offset)) break;
        if (flow.kind === "invalid") {
          walk.invalid.push(offset);
          break;
        }
        reached.set(offset, size);
        const isLast = instruction === block.at(-1);
        if (flow.kind === "conditionalJump") jump(offset, flow.to);
        if (flow.kind === "call") {
          walk.calls.push({ from: offset, to: flow.to, slot: flow.to === null ? memory : null });
          if (endsAt(instruction)) break;
        }
        if (flow.kind === "jump") {
          if (flow.to !== null) jump(offset, flow.to);
          else if (memory !== null) walk.calls.push({ from: offset, to: null, slot: memory });
          else walk.computedJumps.push(offset);
        }
        // The decoder gives a long block in parts.
        if (isLast && (flow.kind === "next" || flow.kind === "call" || flow.kind === "conditionalJump")) position = offset + size;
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
