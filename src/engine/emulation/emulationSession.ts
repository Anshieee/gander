import { ConnectionEnded } from "../../debugger/index.ts";
import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { Location } from "../project/linkScope.ts";
import { LiveValues, registerValue, STACK_SIZE } from "../run/liveValues.ts";
import type { Resume, Run, RunView } from "../run/run.ts";
import { ModuleFiles } from "../crash/core/moduleFiles.ts";
import { codePlaceText } from "../uses/describeUse.ts";
import { type EmulatedCall, readEmulatedCalls } from "./calls.ts";
import { type Argument, parseArgument, splitArguments } from "./argument.ts";
import { findPlace, meaningOf, stopText } from "./describe.ts";
import { Emulation } from "./emulation.ts";
import { resultText } from "./report.ts";

/** A function that the screen emulates. */
export class EmulationSession implements Run {
  private readonly values: LiveValues;
  private readonly files: ModuleFiles;
  private calls: readonly EmulatedCall[] = [];

  private constructor(private readonly open: OpenImage, private readonly path: string, private readonly emulation: Emulation, private readonly start: Address) {
    this.files = new ModuleFiles(async () => path);
    this.values = new LiveValues(emulation.target, (value) => {
      const name = meaningOf(open, emulation, value);
      // A name says more than the text of a string in the file, which it already is.
      return { name, text: name !== null && emulation.toImage(value) === null };
    });
  }

  /** Gets a function ready to run. `path`: the one of the file. `text`: the arguments as the user types them. */
  static async start(open: OpenImage, path: string, start: Address, text: string, breakpoints: readonly Location[]): Promise<{ run: Run; view: RunView } | { problem: string }> {
    const given: Argument[] = [];
    for (const part of splitArguments(text)) {
      const argument = parseArgument(part, open.names);
      if ("problem" in argument) return argument;
      given.push(argument);
    }
    const emulation = await Emulation.start(open, start, given);
    if ("problem" in emulation) return emulation;
    const run = new EmulationSession(open, path, emulation, start);
    for (const at of breakpoints) await run.setBreakpoint(at, true);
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
      case "stepOut": {
        const caller = this.calls[1]?.returnsTo;
        await (caller ? emulation.stepOut(caller) : emulation.run(Infinity)); // the first function returns to nobody
        break;
      }
      case "stepBack": await emulation.stepBack(); break;
      case "run": await emulation.run(Infinity); break;
      case "runTo": {
        if (how.at.path !== this.path) return { problem: "The emulator only has the file of the function" };
        await emulation.runTo(how.at.address);
        break;
      }
      case "giveResult": {
        const argument = parseArgument(how.text, this.open.names);
        if (!("kind" in argument) || argument.kind !== "integer") return { problem: `${how.text} is not a whole number` };
        await emulation.giveResult(argument.value);
      }
    }
    return this.describe();
  }

  async selectThread(): Promise<{ problem: string }> {
    return { problem: "The emulator has only one thread" };
  }

  async getLibrary(): Promise<null> {
    return null;
  }

  interrupt(): void {
    this.emulation.interrupt();
  }

  look(): Promise<RunView> {
    return this.describe();
  }

  /** The emulator never has another file, so the breakpoints of the others wait for a process. */
  async setBreakpoint({ path, address: at }: Location, isOn: boolean): Promise<boolean> {
    if (path === this.path) await this.emulation.setBreakpoint(at, isOn);
    return true;
  }

  async stop(): Promise<void> {
    this.emulation.target.close();
  }

  private async describe(): Promise<RunView> {
    const { open, emulation, start } = this;
    const { target, stop, steps } = emulation;
    const registers = await target.registers();
    const at = await findPlace(open, emulation, registerValue(registers, "rip"), registerValue(registers, "rsp"));
    this.calls = stop.kind === "returned" ? [] : await readEmulatedCalls(open, emulation, registers, this.files);
    const isPaused = stop.kind === "step" || stop.kind === "breakpoint";
    return {
      kind: "emulator",
      at: at && { path: this.path, address: at },
      stopped: stopText(open, emulation, stop),
      isBad: !isPaused && stop.kind !== "returned",
      waitsFor: stop.kind === "import" && stop.how === "call" ? stop.import.name : null,
      ended: stop.kind === "returned",
      result: stop.kind === "returned" ? resultText(open, start, emulation, registers) : null,
      steps, output: "", threads: [],
      calls: this.calls.map(({ at: address }) => ({ at: { path: this.path, address }, module: null, where: codePlaceText(open, address) })),
      ...(await this.values.describe(registers, (top) => target.read(top, STACK_SIZE))),
    };
  }
}
