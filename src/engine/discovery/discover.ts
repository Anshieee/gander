import type { DebugFunction, Image } from "../../loaders/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";
import type { CallTarget, DiscoveredFunction } from "./function.ts";
import { ImportFinder } from "./importStubs.ts";
import type { Walk } from "./walk.ts";
import { Walker } from "./walker.ts";

/** Finds functions from the hints of the file, and then from calls, jumps and pointers. */
export function discoverFunctions(code: Code, memory: Memory, image: Image, debugFunctions: readonly DebugFunction[]): DiscoveredFunction[] {
  const imports = new ImportFinder(code, image);
  const walker = new Walker(code, memory, image, debugFunctions, imports);
  walker.run();
  const { starts, walks } = walker;

  const describeTarget = ({ to, slot }: Walk["exits"][number]): CallTarget => {
    const target = imports.reachedBy(to, slot);
    if (target) return { kind: "import", import: target };
    if (to === null) return { kind: "computed" };
    const position = code.positionOf(to);
    const start = position === null ? undefined : starts.atOrBefore(position);
    if (start === undefined) return { kind: "outside", address: to };
    return start === position ? { kind: "function", address: to } : { kind: "insideFunction", address: to, function: code.addressOf(start) };
  };
  return [...starts].map((start) => {
    const at = code.addressOf(start);
    const walk = walks.get(start);
    if (!walk) return { kind: "importStub", address: at, ...imports.stubAt(start)! };
    return {
      kind: "code",
      address: at,
      ranges: walk.ranges.map((range) => ({ address: code.addressOf(range.start), size: range.end - range.start })),
      calls: walk.exits.map((exit) => ({ from: code.addressOf(exit.from), to: describeTarget(exit) })),
      switches: walk.switches.map(({ from, table, targets }) => ({
        from: code.addressOf(from), table: table.address, targets, size: table.limit.kind === "exact" ? "checked" : "inferred",
      })),
      computedJumps: walk.computedJumps.map((position) => code.addressOf(position)),
      invalid: walk.invalid.map((position) => code.addressOf(position)),
    };
  });
}
