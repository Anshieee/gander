import type { Module } from "../../loaders/index.ts";
import type { Location } from "../project/linkScope.ts";
import type { Address } from "../../shared/index.ts";
import type { MemoryView } from "./liveMemory.ts";
import type { ValuePage } from "../session/rows.ts";
import type { ValueQuestion } from "../session/valuePage.ts";
import type { ShareQuestions } from "./shareRun.ts";
import type { CallQuestion, VariableRow } from "./callVariables.ts";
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

/** Where an address of the code that runs is. */
export type FoundInRun =
  /** Code of a file. `at` is null when gander does not have the file. */
  | { kind: "code"; at: Location | null; module: Module | null }
  | { kind: "memory"; at: Address }
  | { problem: string };

/** `id`: in the words of the target. `name`: with the number that the system gives it. */
export interface RunThread { id: string; name: string; isActive: boolean }

/** What the screen shows of code that runs. */
export interface RunView {
  /** `core`: a process that crashed, which cannot run again. */
  kind: "emulator" | "process" | "core";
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
  /** `what`: a place of a file, which always gives memory, or text such as "0x7ffe10" or "rsp+0x20". */
  find(what: Location | string): Promise<FoundInRun>;
  /** The rows of the region of memory that has the address `inside`. null: there is none. */
  memory(inside: Address, around: Address, margin: number, width: number): Promise<MemoryView | null>;
  /** The value that a variable of the open file has now. null: the memory does not have it. */
  value(question: ValueQuestion): Promise<ValuePage | null>;
  /** The arguments and the local variables of a call. null: the debug information of the open file does not have its function. */
  variables(question: CallQuestion): Promise<VariableRow[] | null>;
  /** Answers what the engine of a library asks. null: only this file is in the memory. */
  readonly shared: ShareQuestions | null;
  /** Describes another thread, which is the one that the next steps run. */
  selectThread(id: string): Promise<RunView | { problem: string } | null>;
  /** The code does not run now. false: its memory does not have the file yet. */
  setBreakpoint(at: Location, isOn: boolean): Promise<boolean>;
  /** Ends it, also while it runs. */
  stop(): Promise<void>;
}
