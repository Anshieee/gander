import type { RegisterValues, StopReason, Target } from "../../debugger/index.ts";
import type { Condition } from "./condition.ts";
import type { Moment } from "./expression.ts";
import { isNormalSignal } from "./signals.ts";

/** Chooses the stops that the user wants to know about. */
export class WantedStops {
  /** For those at breakpoints, system calls, writes and reads. null: all of them. */
  condition: Condition | null = null;
  /** How many `condition` did not want. */
  skipped = 0;
  /** How many of these needed memory that the process does not have. */
  unread = 0;
  /** How many there were, also the skipped ones. */
  hit = 0;
  /** Where the process has the open file. */
  toProcess: Moment["toProcess"] = (at) => at;

  constructor(private readonly target: Target) {}

  async has(reason: StopReason, registers: () => Promise<RegisterValues>): Promise<boolean> {
    if (reason.kind === "signal") return !isNormalSignal(reason); // not every target passes them without a stop
    if (reason.kind === "leavesSystem") return false; // the user wants the arguments
    if (reason.kind !== "breakpoint" && reason.kind !== "entersSystem" && reason.kind !== "writes" && reason.kind !== "badUse") return true;
    this.hit++;
    if (this.condition === null) return true;
    const isWanted = await this.condition({ registers: await registers(), read: (at, size) => this.target.read(at, size), toProcess: this.toProcess, hit: this.hit });
    if (!isWanted) this.skipped++;
    if (isWanted === null) this.unread++;
    return isWanted === true;
  }
}
