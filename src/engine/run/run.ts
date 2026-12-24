import type { Address } from "../../shared/index.ts";

/** How stopped code goes on. */
export type Resume =
  | { kind: "step" | "stepOver" | "stepBack" | "run" }
  | { kind: "runTo"; at: Address }
  /** What the import that stopped it gives back, as the user types it. Only the emulator asks for it. */
  | { kind: "giveResult"; text: string };

/** A value with 8 bytes and what it means: a place, or the text that is there. */
export interface LiveValue { label: string; value: string; meaning: string | null; changed: boolean }

/** What the screen shows of code that runs. */
export interface RunView {
  kind: "emulator" | "process";
  /** The next instruction. null: it is not in the file. */
  at: Address | null;
  stopped: string;
  /** It stopped because of something that is wrong in it. */
  isBad: boolean;
  /** The import that needs a result from the user. */
  waitsFor: string | null;
  ended: boolean;
  /** null: it did not return, or it gives nothing back. */
  result: string | null;
  /** How many instructions ran. null: nobody counts them. */
  steps: number | null;
  registers: readonly LiveValue[];
  /** From the top. */
  stack: readonly LiveValue[];
  /** The last thing that a process wrote. */
  output: string;
}

/** Code that runs under the control of the user: a function in the emulator, or a process. */
export interface Run {
  /** The answer comes when it stops again. null: the program that runs it is gone. */
  resume(how: Resume): Promise<RunView | { problem: string } | null>;
  /** Stops it while it runs. The answer to `resume` says where. */
  interrupt(): void;
  /** The code does not run now. */
  setBreakpoint(at: Address, isOn: boolean): Promise<void>;
  /** Ends it, also while it runs. */
  stop(): Promise<void>;
}
