import type { Connected, Target } from "../../debugger/index.ts";
import { type Address, endsSoon } from "../../shared/index.ts";

/** The server says that the program ended before all that the program wrote is here. Not every server ends with it. In milliseconds. */
const LAST_OUTPUT_WAIT = 300;
/** For a server that does not end, in milliseconds. */
const MAX_WAIT = 1000;

/** `state`: the breakpoints of a process that ran before gander, which goes on alone, or "ours" for one that has to end. */
export async function closeTarget(target: Target, { recorded, ended }: Connected, state: readonly Address[] | "ours" | "ended"): Promise<void> {
  if (state === "ours") {
    target.kill();
  } else if (state !== "ended") {
    for (const at of state) await target.setBreakpoint(at, false);
    await target.detach();
  }
  target.close();
  await (recorded ?? endsSoon(ended, MAX_WAIT)); // the last output can come late
}

/** Waits for the last thing that a program wrote. Not when others can go on and write for a long time: who follows them reads the output at the end. */
export async function lastOutput({ onFork, ended }: Connected): Promise<void> {
  if (!onFork) await endsSoon(ended, LAST_OUTPUT_WAIT);
}
