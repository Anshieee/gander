import { type Address, hex } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { locate } from "../session/place.ts";
import { findUses, type Use } from "../uses/findUses.ts";
import type { ComputedCalls } from "./computedCalls.ts";

/** One call on the way to a function. */
export interface Step {
  /** The function that calls. */
  function: Address;
  /** The instruction that calls. */
  at: Address;
  /** The instruction only takes the address of the next function, so something else can call it. */
  isAddress: boolean;
  /** How a call without an address gets the next function. null: the instruction has the address. */
  through: Through | null;
}

/** `table`: where its first address is, or null when it is no table. `atFirst`: the program can change the data that has the function. */
export interface Through { table: Address | null; atFirst: boolean }

/** Taking an address is a weaker reason than a call, so three calls are as good. */
const COST = { call: 1, address: 3 };

/** Such as `in the table 0x5100, at first`. Empty: the instruction says it all. */
export const throughText = ({ through }: Step): string =>
  [through?.table == null ? "" : `in the table ${hex(through.table)}`, through?.atFirst ? "at first" : ""].filter(Boolean).join(", ");

interface Entry { cost: number; step: Step; next: Address }

interface FoundCallers { steps: readonly Step[]; pointers: readonly Address[] }

/** Who calls each function. It remembers the answers for the next target. */
export class CallerIndex {
  private readonly known = new Map<Address, FoundCallers>();

  /** `computed`: null counts only the calls that have an address. */
  constructor(private readonly open: OpenImage, private readonly computed: ComputedCalls | null) {}

  /** `callee`: a function, or the place of an import. */
  of(callee: Address): FoundCallers {
    let found = this.known.get(callee);
    if (!found) this.known.set(callee, found = this.find(callee));
    return found;
  }

  private find(callee: Address): FoundCallers {
    const { code, functions, memory } = this.open;
    const steps: Step[] = [];
    const pointers: Address[] = [];
    for (const { from, kind } of this.usesOf(callee)) {
      const start = kind === "code" ? functions.startOf(from)! : null;
      if (start === null) pointers.push(from);
      // A function that calls itself is no way to it.
      else if (start !== callee) {
        const { flow, memory: place } = code.block(code.positionOf(from)!)[0]!;
        const isAddress = flow.kind === "next";
        // `call [compare]`, where the variable has `strcmp` when the program starts.
        steps.push({ function: start, at: from, isAddress, through: !isAddress && place !== null && memory.canChange(place) ? { table: null, atFirst: true } : null });
      }
    }
    for (const { function: start, at, called } of this.computed?.to(callee, pointers) ?? []) {
      if (start !== callee) steps.push({ function: start, at, isAddress: false, through: { table: called.table, atFirst: called.canChange } });
    }
    return { steps, pointers };
  }

  /**
   * `findUses` reads all the code of a function to know its parts, which takes seconds for thousands of them. Here
   * a function goes until the next one, so a use of a part that the compiler moved away does not count.
   */
  private *usesOf(callee: Address): Generator<Pick<Use, "from" | "kind">, void> {
    const { code, functions, memory, pointers } = this.open;
    if (!functions.has(callee) || functions.importAt(callee)) return yield* findUses(this.open, locate(this.open, callee)!);
    const start = memory.offsetOf(callee)!;
    const next = functions.nextStart(callee);
    const end = (next === null ? null : memory.offsetOf(next)) ?? start + 1;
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
   * Where the ways end: pointers in the data to the functions that no known call reaches, the closest ones first. Code that
   * uses them, as it does with the methods of a class, can call the function.
   */
  readonly pointers: Address[] = [];
  /** The functions that nothing calls and that no pointer in the data has, the closest ones first. Such code is often a part of a library that the program does not use. */
  readonly uncalled: Address[] = [];

  /**
   * `target`: a function, or the place of an import. `meeting`: it stops when no other function can be closer to both
   * targets, because all the callers of `read` can be most of the program.
   */
  constructor(index: CallerIndex, readonly target: Address, meeting: Callers | null = null) {
    let best = Infinity;
    const waiting: Address[][] = [[target]];
    for (let cost = 0; cost < waiting.length && cost < best; cost++) {
      for (const callee of waiting[cost] ?? []) {
        if (this.costOf(callee) !== cost) continue; // a shorter way came after this one
        best = Math.min(best, cost + (meeting?.costOf(callee) ?? Infinity));
        const { steps, pointers } = index.of(callee);
        if (steps.length === 0) this.pointers.push(...pointers);
        if (steps.length === 0 && pointers.length === 0) this.uncalled.push(callee);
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
