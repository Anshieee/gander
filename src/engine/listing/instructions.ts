import type { Instruction } from "../../decoder/index.ts";
import type { Code } from "../code/code.ts";
import type { CodeRange, DiscoveredFunction } from "../discovery/function.ts";

/** What is at the next position of a function: an instruction, or bytes that no known path reaches. "part": a part of it that the compiler moved away starts there. */
export type Piece = { kind: "instruction"; instruction: Instruction } | { kind: "gap"; position: number; size: number } | { kind: "part"; position: number };

/** Goes through a function in order of address, and then through each of its parts. */
export function* readFunction(code: Code, entry: DiscoveredFunction): Generator<Piece, void> {
  const { ranges, parts } = entry.kind === "code" ? entry : { ranges: [entry], parts: [] };
  let previousEnd: number | null = null;
  let part: CodeRange | undefined;
  for (const range of ranges) {
    let position = code.positionOf(range.address)!;
    const next = parts.find(({ address, size }) => range.address >= address && range.address < address + BigInt(size));
    if (next && next !== part) {
      previousEnd = code.positionOf(next.address)!;
      yield { kind: "part", position: previousEnd };
    }
    part = next;
    if (previousEnd !== null && position > previousEnd) yield { kind: "gap", position: previousEnd, size: position - previousEnd };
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
