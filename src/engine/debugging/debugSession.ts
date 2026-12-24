import { ConnectionEnded } from "../../debugger/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { offsetText } from "../emulation/describe.ts";
import { describeAddress, referenceText } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import { integerOf } from "../run/integers.ts";
import { LiveValues, registerValue } from "../run/liveValues.ts";
import type { Resume, Run, RunView } from "../run/run.ts";
import { Process } from "./process.ts";
import { MEMORY_SIGNALS, signalName } from "./signals.ts";

/** Where siginfo has the address of the memory. */
const SIGNAL_ADDRESS = 16;
const FIRST_PAGE = 0x1000n;

/** A process that the user debugs. */
export class DebugSession implements Run {
  private readonly values: LiveValues;
  /** Ends when the process stops. null: it does not run. */
  private running: Promise<unknown> | null = null;

  private constructor(private readonly open: OpenImage, private readonly process: Process) {
    this.values = new LiveValues(process.target, (value) => {
      const name = this.nameOf(value);
      return { name, text: name === null && value >= FIRST_PAGE };
    });
  }

  /** `how`: `host:port`, or a command that talks with gdbserver. `breakpoints`: those that the user already put. */
  static async start(open: OpenImage, how: string, breakpoints: readonly Address[]): Promise<{ run: DebugSession; view: RunView } | { problem: string }> {
    try {
      const process = await Process.start(open, how);
      if ("problem" in process) return process;
      for (const at of breakpoints) if (!process.ended) await process.setBreakpoint(at, true);
      const run = new DebugSession(open, process);
      return { run, view: await run.describe() };
    } catch (error) {
      if (!(error instanceof ConnectionEnded)) throw error;
      return { problem: "gdbserver ended before the program started" };
    }
  }

  async resume(how: Resume): Promise<RunView | { problem: string } | null> {
    if (how.kind === "stepBack" || how.kind === "giveResult") return { problem: "Only the emulator can go back" };
    const going = this.goOn(how);
    this.running = going;
    const view = await going;
    this.running = null;
    return view;
  }

  private async goOn(how: Exclude<Resume, { kind: "giveResult" }>): Promise<RunView | null> {
    const { process } = this;
    process.forgetInterrupt();
    try {
      switch (how.kind) {
        case "step": await process.step(); break;
        case "stepOver": await process.stepOver(); break;
        case "run": await process.run(); break;
        case "runTo": await process.runTo(how.at); break;
      }
      return await this.describe();
    } catch (error) {
      if (!(error instanceof ConnectionEnded)) throw error;
      return null;
    }
  }

  setBreakpoint(at: Address, isOn: boolean): Promise<void> {
    return this.process.setBreakpoint(at, isOn);
  }

  interrupt(): void {
    this.process.interrupt();
  }

  async stop(): Promise<void> {
    if (this.running) this.interrupt();
    await this.running;
    try {
      await this.process.close();
    } catch (error) {
      if (!(error instanceof ConnectionEnded)) throw error; // it is gone, which is what we want
    }
  }

  private async describe(): Promise<RunView> {
    const { process } = this;
    const { reason } = process.stop;
    const common = { kind: "process", waitsFor: null, result: null, steps: null, output: process.output.text } as const;
    if (process.ended) return { ...common, at: null, stopped: await this.stopText(), isBad: reason.kind === "killed", ended: true, registers: [], stack: [] };
    const registers = await process.registers();
    const at = process.toImage(registerValue(registers, "rip"));
    return {
      ...common, ended: false, at,
      stopped: `${await this.stopText()}${at === null ? ", outside this file" : ""}`,
      isBad: reason.kind === "signal",
      ...(await this.values.describe(registers)),
    };
  }

  private async stopText(): Promise<string> {
    const { reason } = this.process.stop;
    switch (reason.kind) {
      case "exited": return `it ended with ${reason.code}`;
      case "killed": return `${signalName(reason.signal)} ended it`;
      case "signal": {
        const about = MEMORY_SIGNALS.has(reason.signal) ? await this.process.target.about("siginfo") : null;
        return `${signalName(reason.signal)}${about && about.length >= SIGNAL_ADDRESS + 8 ? ` at ${hex(integerOf(about.subarray(SIGNAL_ADDRESS)))}` : ""}`;
      }
      case "interrupted": return "it was stopped while it ran";
      default: return "it is paused";
    }
  }

  /** What a number means when it is an address of the file. */
  private nameOf(value: bigint): string | null {
    const at = this.process.toImage(address(value));
    if (at === null) return null;
    const start = this.open.functions.startOf(at);
    return start === null ? referenceText(describeAddress(this.open, at)) : `${this.open.names.ofFunction(start)}${offsetText(at - start)}`;
  }
}
