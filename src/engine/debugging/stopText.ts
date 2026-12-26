import { hex } from "../../shared/index.ts";
import { blockText, countText } from "../run/blockText.ts";
import { integerOf } from "../run/integers.ts";
import type { Process } from "./process.ts";
import { systemCallName } from "./systemCalls.ts";
import { MEMORY_SIGNALS, signalName } from "./signals.ts";

/** Where siginfo has the address of the memory. */
const SIGNAL_ADDRESS = 16;

/** Why a process does not run now, for the user. */
export async function stopText({ stop: { reason, thread }, thread: active, target }: Process): Promise<string> {
  if (active !== thread) return "another thread stopped";
  switch (reason.kind) {
    case "exited": return `it ended with ${reason.code}`;
    case "killed": return `${signalName(reason.signal)} ended it`;
    case "signal": {
      const about = MEMORY_SIGNALS.has(reason.signal) ? await target.about("siginfo") : null;
      return `${signalName(reason.signal)}${about && about.length >= SIGNAL_ADDRESS + 8 ? ` at ${hex(integerOf(about.subarray(SIGNAL_ADDRESS)))}` : ""}`;
    }
    case "exec": return `it started ${reason.path}`;
    case "entersSystem": return `it calls ${systemCallName(reason.call)} of the system`;
    case "writes": return `${reason.call === null ? "it writes" : `the call ${systemCallName(reason.call)} of the system wrote`} at ${hex(reason.address)}`;
    case "badUse": {
      const where = reason.block && blockText(reason.block, reason.address);
      const [now, before] = reason.how === "write" ? ["writes", "wrote"] : ["reads", "read"];
      return `${reason.call === null ? `it ${now}` : `the call ${systemCallName(reason.call)} of the system ${before}`} ${countText(BigInt(reason.size))} at ${hex(reason.address)}, ${where ?? "which is not of a block that malloc gave"}`;
    }
    case "interrupted": return "it was stopped while it ran";
    default: return "it is paused";
  }
}
