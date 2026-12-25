import type { ImageSymbol } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";
import { nameNeverReturns } from "./noReturn.ts";
import type { StubFinder } from "./stubs.ts";
import type { Walk } from "./walk.ts";

/** What it needs to know of the walk of each function. `jumps`: where the ones that leave it go. */
type Walked = Pick<Walk, "references" | "canReturn"> & { jumps: readonly number[] };

/**
 * The functions that never return, because all their paths end in a call to another one like them, such as `abort`, or because of their name. The
 * code after a call to one of these is often another function. IDA and Ghidra look for them too.
 */
export class Endless {
  private readonly all: Set<number>;
  /** The ones whose name says it, whatever their code looks like. */
  private readonly named: ReadonlySet<number>;
  /** The ones that were here once. They cannot come back, so this always ends. */
  private readonly removed = new Set<number>();

  constructor(private readonly code: Code, private readonly memory: Memory, private readonly stubs: StubFinder, symbols: readonly ImageSymbol[]) {
    this.named = new Set(symbols.filter(nameNeverReturns).map(({ address }) => code.positionOf(address)).filter((position) => position !== null));
    this.all = new Set(this.named);
  }

  get sorted(): Int32Array {
    return Int32Array.from(this.all).sort();
  }

  restore(sorted: Int32Array): void {
    this.all.clear();
    this.removed.clear();
    for (const start of sorted) this.all.add(start);
  }

  isReachedBy(to: Address | null, slot: Address | null): boolean {
    const target = this.stubs.reachedBy(to, slot);
    if (target?.kind === "import") return false;
    const at = target?.address ?? to;
    const position = at === null ? null : this.code.positionOf(at);
    return position !== null && this.all.has(position);
  }

  /** Uses new walks, and gives the functions to walk again: those that call one whose answer changed. */
  update(walks: ReadonlyMap<number, Walked>): number[] {
    const changed = new Set<number>();
    for (let size = -1; size !== changed.size;) {
      size = changed.size;
      for (const [start, { canReturn, jumps }] of walks) {
        const isEndless = !canReturn && jumps.every((to) => this.all.has(to));
        if (isEndless === this.all.has(start) || this.named.has(start) || this.removed.has(start)) continue;
        if (isEndless) this.all.add(start);
        else {
          this.all.delete(start);
          this.removed.add(start);
        }
        changed.add(start);
      }
    }
    return changed.size === 0 ? [] : this.callersOf(changed, walks);
  }

  private callersOf(starts: ReadonlySet<number>, walks: ReadonlyMap<number, Walked>): number[] {
    const places = new Set([...starts].flatMap((start) => {
      const at = this.code.addressOf(start);
      return [at, ...this.stubs.of(at).map((stub) => this.code.addressOf(stub)), ...this.stubs.slotsOf(at)].map((at) => this.memory.offsetOf(at));
    }));
    const callers: number[] = [];
    for (const [start, { references }] of walks) {
      for (let i = 1; i < references.length; i += 2) {
        if (!places.has(references[i]!)) continue;
        callers.push(start);
        break;
      }
    }
    return callers;
  }
}
