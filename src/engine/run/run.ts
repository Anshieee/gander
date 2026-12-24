import type { Module } from "../../loaders/index.ts";
import type { Location } from "../project/linkScope.ts";
import type { FindFile } from "../crash/core/moduleFiles.ts";

/** How stopped code goes on. */
export type Resume =
  | { kind: "step" | "stepOver" | "stepOut" | "stepBack" | "run" }
  | { kind: "runTo"; at: Location }
  /** What the import that stopped it gives back, as the user types it. Only the emulator asks for it. */
  | { kind: "giveResult"; text: string };

/** A value with 8 bytes and what it means: a place, or the text that is there. */
export interface LiveValue { label: string; value: string; meaning: string | null; changed: boolean }

/** A function that did not return yet. */
export interface RunCall {
  /** The call that it waits for, or the next instruction in the first one. null: gander does not have the file. */
  at: Location | null;
  /** null: the address is in no file. */
  module: Module | null;
  where: string;
}

/** `id`: in the words of the target. `name`: with the number that the system gives it. */
export interface RunThread { id: string; name: string; isActive: boolean }

/** What the screen shows of code that runs. */
export interface RunView {
  kind: "emulator" | "process";
  /** The next instruction. null: gander does not have its file. */
  at: Location | null;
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
  /** Those of a process. The registers, the stack and the calls are those of the active one. */
  threads: readonly RunThread[];
  /** The first one is where the code is. */
  calls: readonly RunCall[];
  /** The last thing that a process wrote. */
  output: string;
}

/** Code that runs under the control of the user: a function in the emulator, or a process. */
export interface Run {
  /** The answer comes when it stops again. null: the program that runs it is gone. */
  resume(how: Resume): Promise<RunView | { problem: string } | null>;
  /** Stops it while it runs. The answer to `resume` says where. */
  interrupt(): void;
  /** Describes it again, with files that gander did not find before. null: the program that runs it is gone. */
  look(findFile: FindFile): Promise<RunView | null>;
  /** Gets the file of a library from the computer of the process, by its name such as `libc.so.6`. null: it cannot. */
  getLibrary(name: string): Promise<string | null>;
  /** Describes another thread, which is the one that the next steps run. */
  selectThread(id: string): Promise<RunView | { problem: string } | null>;
  /** The code does not run now. false: its memory does not have the file yet. */
  setBreakpoint(at: Location, isOn: boolean): Promise<boolean>;
  /** Ends it, also while it runs. */
  stop(): Promise<void>;
}
