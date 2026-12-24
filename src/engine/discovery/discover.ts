import type { Instruction } from "../../decoder/index.ts";
import type { Image } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { CallTarget, DiscoveredFunction } from "./function.ts";
import { ImportFinder } from "./importStubs.ts";
import { neverReturns } from "./noReturn.ts";
import { type Walk, walkFunction } from "./walk.ts";

/**
 * Finds functions from the hints of the file, and then from calls and jumps. A function ends where
 * the next one starts. When a new start appears, the function before it is walked again, so the
 * result only depends on the final starts.
 */
export function discoverFunctions(code: Code, image: Image): DiscoveredFunction[] {
  const imports = new ImportFinder(code, image);
  const walks = new Map<number, Walk>();
  const stubs = new Map<number, ReturnType<ImportFinder["stubAt"]>>();
  const stubAt = (position: number) => {
    let stub = stubs.get(position);
    if (stub === undefined) stubs.set(position, stub = imports.stubAt(position));
    return stub;
  };
  const importOf = (to: Address | null, slot: Address | null) => {
    const position = to === null ? null : code.positionOf(to);
    if (position !== null) return stubAt(position)?.import;
    return slot === null ? undefined : imports.atSlot(slot);
  };
  const endsAt = ({ flow, memory }: Instruction) => {
    const target = flow.kind === "call" ? importOf(flow.to, memory) : undefined;
    return target !== undefined && neverReturns(target);
  };

  const starts = new Set<number>();
  let found = positions(code, image.functionHints.map((hint) => hint.address));
  while (found.length > 0) {
    for (const start of found) starts.add(start);
    const sorted = Int32Array.from(starts).sort();
    const isNew = new Set(found);
    const targets: Address[] = [];
    sorted.forEach((start, i) => {
      const next = sorted[i + 1];
      if (stubAt(start) || !(isNew.has(start) || (next !== undefined && isNew.has(next)))) return;
      const walk = walkFunction(code, start, Math.min(next ?? Infinity, code.regionEnd(start)), endsAt);
      walks.set(start, walk);
      for (const { to } of walk.calls) if (to !== null) targets.push(to);
    });
    found = positions(code, targets).filter((position) => !starts.has(position));
  }

  const describeTarget = (to: Address | null, slot: Address | null): CallTarget => {
    const target = importOf(to, slot);
    if (target) return { kind: "import", import: target };
    if (to === null) return { kind: "computed" };
    return { kind: code.positionOf(to) === null ? "outside" : "function", address: to };
  };
  return [...starts].sort((a, b) => a - b).map((start) => {
    const address = code.addressOf(start);
    const stub = stubAt(start);
    if (stub) return { kind: "importStub", address, ...stub };
    const { ranges, calls, computedJumps, invalid } = walks.get(start)!;
    return {
      kind: "code",
      address,
      ranges: ranges.map((range) => ({ address: code.addressOf(range.start), size: range.end - range.start })),
      calls: calls.map(({ from, to, slot }) => ({ from: code.addressOf(from), to: describeTarget(to, slot) })),
      computedJumps: computedJumps.map((position) => code.addressOf(position)),
      invalid: invalid.map((position) => code.addressOf(position)),
    };
  });
}

/** The addresses that have code, once each. */
function positions(code: Code, addresses: readonly Address[]): number[] {
  return [...new Set(addresses.map((address) => code.positionOf(address)).filter((position) => position !== null))];
}
