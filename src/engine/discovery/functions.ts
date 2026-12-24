import type { DebugFunction, Image, Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";
import type { CallTarget, DiscoveredFunction } from "./function.ts";
import { ImportFinder } from "./importStubs.ts";
import type { AnalysisResult } from "./result.ts";
import type { Reference } from "./references.ts";
import type { Walk } from "./walk.ts";
import { Walker } from "./walker.ts";

/**
 * The functions of an image that are known so far, in order of address. They never overlap.
 * It starts with the ones that the file names. `discover` finds the others, and it can also change
 * where a function ends.
 */
export class Functions {
  private readonly imports: ImportFinder;
  private readonly walker: Walker;

  constructor(private readonly code: Code, memory: Memory, image: Image, debugFunctions: readonly DebugFunction[]) {
    this.imports = new ImportFinder(code, image);
    this.walker = new Walker(code, memory, image, debugFunctions, this.imports);
  }

  /** What `discover` found, for `restore`. null: it did not end. */
  get result(): Omit<AnalysisResult, "pointers"> | null {
    return this.walker.result;
  }

  /** Uses what `discover` found in the same file at another time. */
  restore(result: AnalysisResult): void {
    this.walker.restore(result);
  }

  /** Finds functions from the hints of the file, and then from calls, jumps and pointers, in small steps. */
  discover(): Generator<void, void> {
    return this.walker.run();
  }

  get count(): number {
    return this.walker.starts.size;
  }

  *[Symbol.iterator](): Generator<DiscoveredFunction, void> {
    for (const start of this.walker.starts) yield this.describe(start);
  }

  /** The addresses of up to `count` functions, after skipping the first ones. */
  addresses(skip: number, count: number): Address[] {
    return Array.from(this.walker.starts.slice(skip, count), (start) => this.code.addressOf(start));
  }

  /** How many functions start before an address, which can have no code. */
  countBefore(at: Address): number {
    let low = 0;
    let high = this.count;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.addresses(middle, 1)[0]! < at) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** The function that starts at an address. */
  at(address: Address): DiscoveredFunction | null {
    const start = this.startAt(address);
    return start === null ? null : this.describe(start);
  }

  /** A function starts at the address. */
  has(address: Address): boolean {
    return this.startAt(address) !== null;
  }

  /** The import that the function at an address jumps to, when it is a stub. */
  importAt(address: Address): Import | null {
    const start = this.startAt(address);
    return start === null ? null : this.imports.stubAt(start)?.import ?? null;
  }

  /** The import whose address the system writes at an address. */
  importInSlot(slot: Address): Import | null {
    return this.imports.reachedBy(null, slot) ?? null;
  }

  /** The code that uses a range of `Memory.offsetOf`, in the functions that `discover` got to. */
  referencesTo(start: number, end: number): Generator<Reference, void> {
    return this.walker.referencesTo(start, end);
  }

  /** The names of the imports that have stubs, with the addresses of the stubs. */
  *stubs(): Generator<[name: string, addresses: Address[]], void> {
    for (const [name, positions] of this.imports.stubsByName) yield [name, positions.map((position) => this.code.addressOf(position))];
  }

  /** The start of the function that has the code at an address. */
  startOf(at: Address): Address | null {
    const position = this.code.positionOf(at);
    const start = position === null ? null : this.walker.startOf(position);
    return start === null ? null : this.code.addressOf(start);
  }

  private startAt(address: Address): number | null {
    const position = this.code.positionOf(address);
    return position !== null && this.walker.starts.atOrBefore(position) === position ? position : null;
  }

  private describe(start: number): DiscoveredFunction {
    const { code } = this;
    const at = code.addressOf(start);
    const stub = this.imports.stubAt(start);
    if (stub) return { kind: "importStub", address: at, ...stub };
    const walk = this.walker.walkOf(start);
    return {
      kind: "code",
      address: at,
      ranges: walk.ranges.map((range) => ({ address: code.addressOf(range.start), size: range.end - range.start })),
      otherEntries: walk.otherEntries.map((position) => code.addressOf(position)),
      calls: walk.exits.map((exit) => ({ from: code.addressOf(exit.from), to: this.describeTarget(exit) })),
      switches: walk.switches.map(({ from, table, targets }) => ({
        from: code.addressOf(from), table: table.address, targets, size: table.limit.kind === "exact" ? "checked" : "inferred",
      })),
      computedJumps: walk.computedJumps.map((position) => code.addressOf(position)),
      invalid: walk.invalid.map((position) => code.addressOf(position)),
    };
  }

  private describeTarget({ to, slot }: Walk["exits"][number]): CallTarget {
    const { code } = this;
    const target = this.imports.reachedBy(to, slot);
    if (target) return { kind: "import", import: target };
    if (to === null) return { kind: "computed" };
    const position = code.positionOf(to);
    const start = position === null ? undefined : this.walker.starts.atOrBefore(position);
    if (start === undefined) return { kind: "outside", address: to };
    return start === position ? { kind: "function", address: to } : { kind: "insideFunction", address: to, function: code.addressOf(start) };
  }
}
