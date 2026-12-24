import type { CallArgument, DebugFunction, Place } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { calledBefore } from "../crash/findCrash.ts";
import type { OpenImage } from "../openImage.ts";
import { conventionAt } from "../inference/convention.ts";
import { registerOf } from "../inference/variables.ts";
import { type CallState, numberIn, type PlaceSource, placeValue } from "./placeValue.ts";
import type { FileInRun, SettledMemory } from "./runValues.ts";

/** What the functions that did not return know about each other. */
export class CallPlaces implements PlaceSource {
  /** From the one that runs. */
  calls: readonly CallState[] = [];

  constructor(private readonly open: OpenImage, private readonly memory: SettledMemory, private readonly file: FileInRun) {}

  read(at: bigint, size: number): Uint8Array {
    return this.memory.read(address(at), size);
  }

  toRun(at: Address): Address | null {
    return this.file.toRun(at);
  }

  isChangedByCalls(call: CallState, name: string): boolean {
    const at = this.addressOf(call);
    const register = registerOf(name);
    return register !== null && conventionAt(this.open, at === null ? null : this.open.functions.startOf(at)).changedByCalls.includes(register);
  }

  /** The address in the open file. A call at the end of a function returns to the address after it, so this is the byte before. */
  addressOf({ pc, isExact }: CallState): Address | null {
    return this.file.toFile(isExact ? pc : pc - 1n);
  }

  given(call: CallState, { register, parameter }: Pick<CallArgument, "register" | "parameter">): { place: Place; caller: CallState } | null {
    const caller = this.calls[this.calls.indexOf(call) + 1];
    const [from, own] = [caller && !caller.isExact ? this.addressOf(caller) : null, this.addressOf(call)];
    if (from === null || own === null) return null;
    const returnsTo = address(from + 1n);
    const all = this.open.debug.calls.returningTo(returnsTo);
    const found = all.find((argument) => (register === null ? argument.parameter === parameter : argument.register === register));
    // The function that was called can have ended with a jump to this one, which got other arguments.
    if (!found || !this.isCall(returnsTo, all, caller!, this.functionAt(own)!.ranges[0]!.start)) return null;
    return { place: found.place, caller: caller! };
  }

  /** The call before an address goes to the function that starts at `start`. */
  private isCall(returnsTo: Address, all: readonly CallArgument[], caller: CallState, start: Address): boolean {
    const to = calledBefore(this.open, returnsTo);
    if (to !== null) return this.open.functions.realStart(to) === start;
    const target = all.find(({ register, parameter }) => register === null && parameter === null);
    return target !== undefined && numberIn(placeValue(target.place, 8, caller, true, this)) === this.file.toRun(start);
  }

  functionAt(at: Address): DebugFunction | null {
    const start = this.open.functions.startOf(at);
    const has = (debug: DebugFunction | undefined) => debug?.ranges.some(({ start, size }) => at >= start && at < start + size);
    const debug = start === null ? undefined : this.open.debugFunctions.get(start);
    // The compiler can move a part of a function away from its start.
    return (has(debug) ? debug : this.open.debug.functions.find(has)) ?? null;
  }
}
