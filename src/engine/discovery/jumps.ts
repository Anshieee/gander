import type { Code } from "../code/code.ts";
import type { Extents } from "./extents.ts";
import type { Parts } from "./parts.ts";
import type { SortedPositions } from "./sorted.ts";
import type { StubFinder } from "./stubs.ts";

type Walks = ReadonlyMap<number, { jumps: readonly number[] }>;

/** Says what the jumps that leave a function find: another function, or a place inside one. */
export class Jumps {
  /** The function whose jumps found each start. A start that several functions jump to is not here. */
  private readonly roots = new Map<number, number>();
  /** The places inside a function that only a jump found. */
  private readonly inside = new Set<number>();

  constructor(private readonly code: Code, private readonly stubs: StubFinder, private readonly extents: Extents, private readonly parts: Parts) {}

  /**
   * A jump that leaves a function goes to another function, or to a part that the compiler moved away, as GCC does with rare code
   * in `name.cold`. Such a part can have many entries, and it jumps back to the middle of its function.
   *
   * Gives the places where the jumps of some functions go, in order, and what says for each one, in that order, if a function starts there.
   */
  read(from: ReadonlySet<number>, walks: Walks, starts: SortedPositions, isReached: (position: number) => boolean): { places: number[]; isFunction: (position: number) => boolean } {
    const jumps = new Map<number, Set<number>>(); // where they go -> the functions that have them
    for (const start of from) {
      for (const to of walks.get(start)!.jumps) jumps.set(to, (jumps.get(to) ?? new Set()).add(this.rootOf(start)));
    }
    const isEntry = (position: number, before: number | undefined) => {
      if (this.code.looksLikeFunction(this.code.addressOf(position))) return false;
      const [root, ...others] = jumps.get(position)!;
      return isReached(position) || (before !== undefined && others.length === 0 && this.rootOf(before) === root);
    };
    let last: number | undefined;
    const isInside = (position: number) => {
      // All the stubs together can have one extent, as if they were one function.
      if (this.stubs.stubAt(position) !== null) return false;
      if (this.extents.hasInside(position)) return true;
      const before = starts.atOrBefore(position);
      return isEntry(position, last === undefined || (before !== undefined && before > last) ? before : last);
    };
    const isFunction = (position: number) => {
      if (isInside(position)) {
        this.inside.add(position);
        return false;
      }
      const [root, ...others] = jumps.get(position)!;
      if (others.length === 0) this.roots.set(position, root!);
      last = position;
      return true;
    };
    return { places: [...jumps.keys()].sort((a, b) => a - b), isFunction };
  }

  /** The places inside a function that no other one jumps to, because the code that did is one of its parts now. It gives each one once. */
  fromInside(walks: Walks, starts: SortedPositions): number[] {
    const functionAt = (position: number) => this.parts.functionOf(starts.atOrBefore(position)!);
    const fromOthers = new Set([...walks].flatMap(([start, { jumps }]) => jumps.filter((to) => functionAt(to) !== this.parts.functionOf(start))));
    const places = [...this.inside].filter((place) => !fromOthers.has(place));
    for (const place of places) this.inside.delete(place);
    return places;
  }

  clear(): void {
    this.roots.clear();
    this.inside.clear();
  }

  /** The function that jumps to a part of it that starts at a position, or the function itself. */
  private rootOf(start: number): number {
    return this.roots.get(start) ?? this.parts.functionOf(start);
  }
}
