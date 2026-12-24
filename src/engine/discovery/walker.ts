import type { DebugFunction, Image } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";
import { Extents } from "./extents.ts";
import { findPointers } from "./findPointers.ts";
import type { ImportFinder } from "./importStubs.ts";
import { neverReturns } from "./noReturn.ts";
import { type Reference, type References, NO_REFERENCES, referencesBetween, sortReferences } from "./references.ts";
import { SortedPositions } from "./sorted.ts";
import { type Surroundings, type Walk, walkFunction } from "./walk.ts";

/** What the analysis needs to remember of a walk. A large program has a million functions, so the rest is worked out again. */
type WalkSummary = Pick<Walk, "ranges" | "openTables" | "references">;

/** More than what a screen shows. */
const MAX_RECENT = 200;

/**
 * Walks all functions. A function ends where the next one starts, so when a new start appears, the
 * function before it is walked again. The same happens when something outside reaches the middle
 * of a function.
 */
export class Walker {
  /** The functions that `run` got to. */
  private readonly walks = new Map<number, WalkSummary>();
  /** The last walks that something asked for. */
  private readonly recent = new Map<number, Walk>();
  /** All of them, when `run` ended. */
  private references: References | null = null;
  starts: SortedPositions;
  private readonly known: Set<number>;
  private readonly entries: Set<number>;
  private readonly extents: Extents;
  /** Data that code points to. It only grows, so the sizes of the tables cannot change forever. */
  private readonly data = new Set<Address>();
  private readonly codeReferences = new Set<number>();
  private dataAfter: Surroundings["dataAfter"] = null;

  constructor(private readonly code: Code, private readonly memory: Memory, private readonly image: Image, debugFunctions: readonly DebugFunction[], private readonly imports: ImportFinder) {
    this.extents = new Extents(code, [...image.codeExtents, ...debugFunctions.flatMap(({ ranges }) => ranges.slice(0, 1))]);
    this.known = new Set(this.positions([...image.functionHints.map((hint) => hint.address), ...debugFunctions.map(({ ranges }) => ranges[0]!.start)]));
    this.entries = new Set(this.positions(image.landingPads));
    this.starts = new SortedPositions(this.known);
  }

  /** Stops after each function, so that whoever runs it can do something else in between. */
  *run(): Generator<void, void> {
    yield* this.follow(this.starts);
    yield* this.closeTables();
    // Last, because a pointer can also lead to a case of a switch, which is not a function.
    yield* this.followPointers(this.positions(this.image.pointers.map(({ to }) => to).filter((to) => !this.code.isData(to))));
    if (this.image.fixedAddress) yield* this.followPointers(findPointers(this.code, this.memory, this.image));
    this.references = sortReferences(Array.from(this.walks.values(), ({ references }) => references));
    for (const walk of this.walks.values()) walk.references = NO_REFERENCES;
  }

  /** The walk of a function. When `run` did not get to it yet, this walks it now. */
  walkOf(start: number): Walk {
    const known = this.recent.get(start);
    if (known) return known;
    const walk = this.walk(start, new SortedPositions(this.entries));
    if (!this.walks.has(start)) return walk; // it can still change
    this.recent.set(start, walk);
    if (this.recent.size > MAX_RECENT) this.recent.delete(this.recent.keys().next().value!);
    return walk;
  }

  /** The code that uses a range of `Memory.offsetOf`, in the functions that `run` got to. */
  *referencesTo(start: number, end: number): Generator<Reference, void> {
    if (this.references) return yield* referencesBetween(this.references, start, end);
    for (const { references } of this.walks.values()) {
      for (let i = 0; i < references.length; i += 2) {
        const to = references[i + 1]!;
        if (to >= start && to < end) yield { from: references[i]!, to };
      }
    }
  }

  /** The start of the function that has the code at a position. */
  startOf(position: number): number | null {
    const start = this.starts.atOrBefore(position);
    if (start === undefined) return null;
    const stub = this.imports.stubAt(start);
    const ranges = stub ? [{ start, end: start + stub.size }] : (this.walks.get(start) ?? this.walkOf(start)).ranges;
    return ranges.some((range) => position >= range.start && position < range.end) ? start : null;
  }

  private *followPointers(places: readonly number[]): Generator<void, void> {
    for (;;) {
      const changed = this.add([...places, ...this.codeReferences].filter((position) => !this.isReached(position)), "pointer");
      if (changed.length === 0) return;
      yield* this.follow(changed);
      yield* this.closeTables();
    }
  }

  /** Walks these functions, and then what they lead to. */
  private *follow(pending: Iterable<number>): Generator<void, void> {
    for (;;) {
      const entries = new SortedPositions(this.entries);
      const calls: number[] = [];
      const jumps: number[] = [];
      for (const start of pending) {
        if (this.imports.stubAt(start)) continue;
        const walk = this.walk(start, entries);
        this.walks.set(start, { ranges: walk.ranges, openTables: walk.openTables, references: walk.references });
        this.recent.delete(start);
        for (const at of walk.data) this.data.add(at);
        for (const position of walk.codeReferences) this.codeReferences.add(position);
        for (const { kind, to } of walk.exits) {
          const position = to === null ? null : this.code.positionOf(to);
          if (position !== null) (kind === "call" ? calls : jumps).push(position);
        }
        yield;
      }
      const changed = [...this.add(calls, "call"), ...this.add(jumps, "jump")];
      if (changed.length === 0) return;
      pending = new SortedPositions(changed);
    }
  }

  private walk(start: number, entries: SortedPositions): Walk {
    const { code, memory, imports, dataAfter } = this;
    const limit = Math.min(this.starts.between(start + 1, code.size)[0] ?? Infinity, code.regionEnd(start));
    return walkFunction(start, {
      code, memory, limit, dataAfter,
      otherEntries: [...entries.between(start + 1, limit)],
      endsAt: ({ flow, memory: slot }) => {
        const target = flow.kind === "call" ? imports.reachedBy(flow.to, slot) : undefined;
        return target !== undefined && neverReturns(target);
      },
    });
  }

  /** Adds the places that are new, and gives the functions to walk because of them. */
  private add(places: readonly number[], from: "call" | "jump" | "pointer"): number[] {
    const added = places.filter((position) => {
      if (this.known.has(position) || this.entries.has(position)) return false;
      // A call always reaches a function. Something else can reach the middle of one.
      (from !== "call" && this.extents.hasInside(position) ? this.entries : this.known).add(position);
      return true;
    });
    const before = this.starts;
    this.starts = new SortedPositions(this.known);
    // The function that has the place now, and the one that had it before.
    return added.flatMap((position) => [this.starts.atOrBefore(position)!, before.atOrBefore(position) ?? position]);
  }

  /** Uses the data that the code points to as the end of the jump tables that have no check. */
  private *closeTables(): Generator<void, void> {
    for (let count = -1; count !== this.data.size;) {
      count = this.data.size;
      const dataAfter = this.dataAfter = findNext(this.data);
      yield* this.follow([...this.walks].filter(([, walk]) => walk.openTables.some(({ table, end }) => dataAfter(table) !== end)).map(([start]) => start));
    }
  }

  private isReached(position: number): boolean {
    const start = this.starts.atOrBefore(position);
    const walk = start === undefined ? undefined : this.walks.get(start);
    return walk?.ranges.some((range) => position >= range.start && position < range.end) ?? false;
  }

  /** The positions of the addresses that have code. */
  private positions(addresses: readonly Address[]): number[] {
    return addresses.map((at) => this.code.positionOf(at)).filter((position) => position !== null);
  }
}

function findNext(addresses: Iterable<Address>): (after: Address) => Address | null {
  const sorted = BigUint64Array.from(addresses).sort();
  return (after) => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sorted[middle]! <= after) low = middle + 1;
      else high = middle;
    }
    return low < sorted.length ? address(sorted[low]!) : null;
  };
}
