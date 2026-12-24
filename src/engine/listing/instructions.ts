import type { Instruction } from "../../decoder/index.ts";
import type { Code } from "../code/code.ts";
import type { DiscoveredFunction } from "../discovery/function.ts";

/** What is at the next position of a function: an instruction, or bytes that no known path reaches. */
export type Piece = { kind: "instruction"; instruction: Instruction } | { kind: "gap"; position: number; size: number };

/** Goes through a function in order of address. */
export function* readFunction(code: Code, entry: DiscoveredFunction): Generator<Piece, void> {
  let previousEnd: number | null = null;
  for (const range of entry.kind === "code" ? entry.ranges : [entry]) {
    let position = code.positionOf(range.address)!;
    if (previousEnd !== null) yield { kind: "gap", position: previousEnd, size: position - previousEnd };
    const end = position + range.size;
    while (position < end) {
      for (const instruction of code.block(position)) {
        if (position >= end) break;
        if (instruction.flow.kind === "invalid") {
          // Two paths read the same bytes in different ways. The pieces follow the first one.
          yield { kind: "gap", position: instruction.offset, size: end - instruction.offset };
          position = end;
          break;
        }
        yield { kind: "instruction", instruction };
        position = instruction.offset + instruction.size;
      }
    }
    previousEnd = end;
  }
}
