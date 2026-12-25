import type { RegisterValues, StopReason, Target } from "../../debugger/index.ts";
import type { Condition } from "./condition.ts";
import { isNormalSignal } from "./signals.ts";

/** Chooses the stops that the user wants to know about. */
export class WantedStops {
  /** For those at breakpoints, system calls and writes. null: all of them. */
  condition: Condition | null = null;
  /** How many `condition` did not want. */
  skipped = 0;

  constructor(private readonly target: Target) {}

  async has(reason: StopReason, registers: () => Promise<RegisterValues>): Promise<boolean> {
    if (reason.kind === "signal") return !isNormalSignal(reason); // not every target passes them without a stop
    if (reason.kind === "leavesSystem") return false; // the user wants the arguments
    if ((reason.kind !== "breakpoint" && reason.kind !== "entersSystem" && reason.kind !== "writes") || this.condition === null) return true;
    const isWanted = await this.condition(await registers(), (at, size) => this.target.read(at, size));
    if (!isWanted) this.skipped++;
    return isWanted;
  }
}
