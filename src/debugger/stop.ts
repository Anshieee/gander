import { type Address, address } from "../shared/index.ts";

/** Why a program does not run now. */
export type StopReason =
  /** One instruction ran, or the last step back got here. */
  | { kind: "step" }
  | { kind: "breakpoint" }
  /** The user stopped it. */
  | { kind: "interrupted" }
  /** An instruction uses memory in a way that it cannot. */
  | { kind: "badAccess"; how: "read" | "write" | "execute"; address: Address }
  | { kind: "division" }
  | { kind: "systemCall" }
  | { kind: "notInstruction" }
  /** It is an instruction, but this target cannot run it. */
  | { kind: "notSupported" }
  /** `signal` has the number that GDB gives it, which is not always the one of the system. */
  | { kind: "signal"; signal: number }
  | { kind: "exited"; code: number }
  /** A signal ended the program. */
  | { kind: "killed"; signal: number };

export interface Stop {
  reason: StopReason;
  /** How many instructions ran since the start. null: the target does not count them. */
  steps: number | null;
  /** The one that stopped, in the words of the target. null: it does not say it. */
  thread: string | null;
}

const INTERRUPT = 2;
const TRAP = 5; // and 0 when it stopped only because the target took control of it

/** Reads the answer that a target gives when it stops, such as `T05thread:1;`. */
export function parseStop(text: string): Stop {
  const signal = parseInt(text.slice(1, 3), 16);
  if (text.startsWith("W")) return { reason: { kind: "exited", code: signal }, steps: null, thread: null };
  if (text.startsWith("X")) return { reason: { kind: "killed", signal }, steps: null, thread: null };
  const fields = new Map(text.slice(3).split(";").map((field) => field.split(":", 2) as [string, string]));
  const steps = fields.get("gander.steps");
  return { reason: describeReason(signal, fields), steps: steps === undefined ? null : parseInt(steps, 16), thread: fields.get("thread") ?? null };
}

/** Our emulator says exactly what happened. Other targets only give the signal. */
function describeReason(signal: number, fields: ReadonlyMap<string, string>): StopReason {
  const reason = fields.get("gander.reason");
  switch (reason) {
    case "read": case "write": case "execute":
      return { kind: "badAccess", how: reason, address: address(BigInt(`0x${fields.get("gander.address")}`)) };
    case "step": case "breakpoint": case "interrupted": case "division": case "systemCall": case "notInstruction": case "notSupported":
      return { kind: reason };
  }
  if (fields.has("swbreak") || fields.has("hwbreak")) return { kind: "breakpoint" };
  return signal === TRAP || signal === 0 ? { kind: "step" } : signal === INTERRUPT ? { kind: "interrupted" } : { kind: "signal", signal };
}
