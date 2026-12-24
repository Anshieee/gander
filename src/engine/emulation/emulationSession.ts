import { ConnectionEnded } from "../../debugger/index.ts";
import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { LiveValues, registerValue } from "../run/liveValues.ts";
import type { Resume, Run, RunView } from "../run/run.ts";
import { type Argument, parseArgument, splitArguments } from "./argument.ts";
import { findPlace, meaningOf, stopText } from "./describe.ts";
import { Emulation } from "./emulation.ts";
import { resultText } from "./report.ts";

/** A function that the screen emulates. */
export class EmulationSession implements Run {
  private readonly values: LiveValues;

  private constructor(private readonly open: OpenImage, private readonly emulation: Emulation, private readonly start: Address) {
    this.values = new LiveValues(emulation.target, (value) => {
      const name = meaningOf(open, emulation, value);
      // A name says more than the text of a string in the file, which it already is.
      return { name, text: name !== null && emulation.toImage(value) === null };
    });
  }

  /** Gets a function ready to run. `text`: the arguments as the user types them. */
  static async start(open: OpenImage, start: Address, text: string, breakpoints: readonly Address[]): Promise<{ run: Run; view: RunView } | { problem: string }> {
    const given: Argument[] = [];
    for (const part of splitArguments(text)) {
      const argument = parseArgument(part, open.names);
      if ("problem" in argument) return argument;
      given.push(argument);
    }
    const emulation = await Emulation.start(open, start, given);
    if ("problem" in emulation) return emulation;
    for (const at of breakpoints) await emulation.setBreakpoint(at, true);
    const run = new EmulationSession(open, emulation, start);
    return { run, view: await run.describe() };
  }

  async resume(how: Resume): Promise<RunView | { problem: string } | null> {
    try {
      return await this.goOn(how);
    } catch (error) {
      if (!(error instanceof ConnectionEnded)) throw error;
      await this.stop();
      return null;
    }
  }

  private async goOn(how: Resume): Promise<RunView | { problem: string }> {
    const { emulation } = this;
    switch (how.kind) {
      case "step": await emulation.step(); break;
      case "stepOver": await emulation.stepOver(); break;
      case "stepBack": await emulation.stepBack(); break;
      case "run": await emulation.run(Infinity); break;
      case "runTo": await emulation.runTo(how.at); break;
      case "giveResult": {
        const argument = parseArgument(how.text, this.open.names);
        if (!("kind" in argument) || argument.kind !== "integer") return { problem: `${how.text} is not a whole number` };
        await emulation.giveResult(argument.value);
      }
    }
    return this.describe();
  }

  interrupt(): void {
    this.emulation.interrupt();
  }

  setBreakpoint(at: Address, isOn: boolean): Promise<void> {
    return this.emulation.setBreakpoint(at, isOn);
  }

  async stop(): Promise<void> {
    this.emulation.target.close();
  }

  private async describe(): Promise<RunView> {
    const { open, emulation, start } = this;
    const { target, stop, steps } = emulation;
    const registers = await target.registers();
    const isPaused = stop.kind === "step" || stop.kind === "breakpoint";
    return {
      kind: "emulator",
      at: await findPlace(open, emulation, registerValue(registers, "rip"), registerValue(registers, "rsp")),
      stopped: stopText(open, emulation, stop),
      isBad: !isPaused && stop.kind !== "returned",
      waitsFor: stop.kind === "import" && stop.how === "call" ? stop.import.name : null,
      ended: stop.kind === "returned",
      result: stop.kind === "returned" ? resultText(open, start, emulation, registers) : null,
      steps, output: "",
      ...(await this.values.describe(registers)),
    };
  }
}
