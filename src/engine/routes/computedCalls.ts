import type { Address } from "../../shared/index.ts";
import type { SlotTarget } from "../discovery/function.ts";
import type { Called } from "../inference/called.ts";
import { followCalls } from "../inference/followValues.ts";
import { hasTooMuchCode } from "../inference/tooMuchCode.ts";
import type { OpenImage } from "../openImage.ts";

/** A call that has no address, and what it reaches. */
export interface ComputedCall { function: Address; at: Address; called: Called }

/** In bytes, from a pointer back to the start of its table. */
const MAX_TABLE = 0x10000;
/**
 * How many addresses that the code has, before a pointer, can be the start of its table. The closest one is enough for almost
 * all the tables of real programs, but the compiler can also put in the code the address of a field, or one before the table.
 */
const MAX_STARTS = 2;

/** The calls that get the address of a function from data, such as a table. It looks only at the code that can have one, because to follow the values of all of it is slow. */
export class ComputedCalls {
  private readonly known = new Map<Address, readonly ComputedCall[]>();

  constructor(private readonly open: OpenImage) {}

  /** `pointers`: the data that has the address of `callee`. */
  to(callee: Address, pointers: readonly Address[]): ComputedCall[] {
    const { functions } = this.open;
    const imported = functions.importAt(callee) ?? functions.importInSlot(callee);
    const isCallee = (target: SlotTarget) => (target.kind === "import" ? target.import === imported : target.address === callee);
    const places = new Set([...pointers, ...(imported?.slots.filter((slot) => !this.isRead(slot)) ?? [])].flatMap((at) => this.usersOf(at)));
    return [...places].flatMap((start) => this.in(start)).filter(({ called }) => called.targets.some(isCallee));
  }

  /** Code reads the place itself, as in `call [strcmp]`, so it is no part of a table. */
  private isRead(slot: Address): boolean {
    const { code, functions, memory } = this.open;
    const at = memory.offsetOf(slot);
    return at !== null && functions.referencesTo(at, at + 1).some(({ from }) => {
      const { memory: place, operation } = code.block(from)[0]!;
      return place === slot && operation.kind !== "address";
    });
  }

  /** The functions that use the data with a pointer. */
  private usersOf(pointer: Address): Address[] {
    const { code, functions, memory } = this.open;
    const last = memory.offsetOf(pointer);
    if (last === null) return [];
    const users: Address[] = [];
    const starts = new Set<number>();
    for (const { from, to } of [...functions.referencesTo(Math.max(0, last - MAX_TABLE), last + 1)].reverse()) {
      if (starts.add(to).size > MAX_STARTS) break;
      const user = functions.startOf(code.addressOf(from));
      if (user !== null) users.push(user);
    }
    return users;
  }

  private in(start: Address): readonly ComputedCall[] {
    let calls = this.known.get(start);
    if (!calls) this.known.set(start, calls = this.read(start));
    return calls;
  }

  private read(start: Address): ComputedCall[] {
    const entry = this.open.functions.at(start);
    if (entry?.kind !== "code" || hasTooMuchCode(entry)) return [];
    if (entry.computedJumps.length === 0 && !entry.calls.some(({ to }) => to.kind === "computed")) return [];
    return [...followCalls(this.open, entry).called].map(([at, called]) => ({ function: start, at, called }));
  }
}
