import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { locate } from "../session/place.ts";
import { findUses, type Use } from "../uses/findUses.ts";

/** One call on the way to a function. */
export interface Step {
  /** The function that calls. */
  function: Address;
  /** The instruction that calls. */
  at: Address;
  /** The instruction only takes the address of the next function, so something else can call it. */
  isAddress: boolean;
}

/** Taking an address is a weaker reason than a call, so three calls are as good. */
const COST = { call: 1, address: 3 };

interface Entry { cost: number; step: Step; next: Address }

interface FoundCallers { steps: readonly Step[]; pointers: readonly Address[] }

/** Who calls each function. It remembers the answers for the next target. */
export class CallerIndex {
  private readonly known = new Map<Address, FoundCallers>();

  constructor(private readonly open: OpenImage) {}

  /** `callee`: a function, or the place of an import. */
  of(callee: Address): FoundCallers {
    let found = this.known.get(callee);
    if (!found) this.known.set(callee, found = this.find(callee));
    return found;
  }

  private find(callee: Address): FoundCallers {
    const { code, functions } = this.open;
    const steps: Step[] = [];
    const pointers: Address[] = [];
    for (const { from, kind } of this.usesOf(callee)) {
      const start = kind === "code" ? functions.startOf(from)! : null;
      if (start === null) pointers.push(from);
      // A function that calls itself is no way to it.
      else if (start !== callee) steps.push({ function: start, at: from, isAddress: code.block(code.positionOf(from)!)[0]!.flow.kind === "next" });
    }
    return { steps, pointers };
  }

  /**
   * `findUses` reads all the code of a function to know its parts, which takes seconds for thousands of them. Here
   * a function goes until the next one, so a jump to a part that the compiler moved away does not count.
   */
  private *usesOf(callee: Address): Generator<Pick<Use, "from" | "kind">, void> {
    const { code, functions, memory, pointers } = this.open;
    if (!functions.has(callee) || functions.importAt(callee)) return yield* findUses(this.open, locate(this.open, callee)!);
    const start = memory.offsetOf(callee)!;
    const [next] = functions.addresses(functions.countBefore(callee) + 1, 1);
    const end = (next === undefined ? null : memory.offsetOf(next)) ?? start + 1;
    const others = [...functions.stubsOf(callee), ...functions.slotsOf(callee)].map((at) => memory.offsetOf(at)!);
    for (const [first, last] of [[start, end] as const, ...others.map((at) => [at, at + 1] as const)]) {
      for (const { from } of functions.referencesTo(first, last)) yield { from: code.addressOf(from), kind: "code" };
      for (const { at } of pointers.to(first, last)) yield { from: at, kind: "pointer" };
    }
  }
}

/** The functions that can reach one, with the shortest way from each. */
export class Callers {
  private readonly entries = new Map<Address, Entry>();
  /**
   * Where the ways end: pointers in the data to the functions that nothing calls, the closest ones first. Code that uses
   * them, as it does with the methods of a class, can call the function.
   */
  readonly pointers: Address[] = [];

  /** `target`: a function, or the place of an import. */
  constructor(index: CallerIndex, readonly target: Address) {
    const waiting: Address[][] = [[target]];
    for (let cost = 0; cost < waiting.length; cost++) {
      for (const callee of waiting[cost] ?? []) {
        if (this.costOf(callee) !== cost) continue; // a shorter way came after this one
        const { steps, pointers } = index.of(callee);
        if (steps.length === 0) this.pointers.push(...pointers);
        for (const step of steps) {
          const total = cost + (step.isAddress ? COST.address : COST.call);
          const known = this.costOf(step.function);
          if (known !== null && known <= total) continue;
          this.entries.set(step.function, { cost: total, step, next: callee });
          (waiting[total] ??= []).push(step.function);
        }
      }
    }
  }

  /** null: the function does not reach the target. */
  costOf(start: Address): number | null {
    return start === this.target ? 0 : this.entries.get(start)?.cost ?? null;
  }

  get functions(): Iterable<Address> {
    return [this.target, ...this.entries.keys()];
  }

  /** The calls from a function to the target. */
  wayFrom(start: Address): Step[] {
    const steps: Step[] = [];
    for (let at = start; at !== this.target;) {
      const { step, next } = this.entries.get(at)!;
      steps.push(step);
      at = next;
    }
    return steps;
  }
}
