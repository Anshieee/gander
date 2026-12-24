import { connectToServer, type Output, type RegisterValues, type Stop, Target } from "../../debugger/index.ts";
import { type Decoder, type Instruction, openDecoder } from "../../decoder/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { integerOf } from "../run/integers.ts";
import { registerValue } from "../run/liveValues.ts";
import { ProcessModules } from "./modules.ts";
import { NORMAL_SIGNALS } from "./signals.ts";

/** The type of the entry of auxv with the first instruction of the program. */
const ENTRY = 9;
/** Enough for the headers of the file and its build ID. */
const START_SIZE = 0x400;
const MAX_INSTRUCTION = 15;

/** A process of the open file. All its addresses are those that the process sees. */
export class Process {
  private readonly breakpoints = new Set<Address>();
  /** The end of `runTo`. */
  private temporary: Address | null = null;
  /** The user asked to stop, which must also work while the process is stopped for a moment. */
  private isInterrupted = false;
  /** Those of the last stop, because each question can take long. null: nobody asked for them. */
  private known: Promise<RegisterValues> | null = null;

  private constructor(
    readonly target: Target, readonly modules: ProcessModules, private readonly decoder: Decoder, readonly output: Output,
    /** The process ran before gander, so gander must not end it. */
    readonly wasRunning: boolean, public stop: Stop,
  ) {}

  /** `path`: the one of the open file. `how`: `host:port`, or a command that talks with gdbserver. A program that starts now runs until its first instruction. */
  static async start({ image, memory }: OpenImage, path: string, how: string): Promise<Process | { problem: string }> {
    const { entry, mappings, details } = image;
    if (entry === null) return { problem: "only a program can run, and this file has no entry point" };
    const connected = await connectToServer(how);
    if ("problem" in connected) return connected;
    const { channel, output } = connected;
    let target: Target;
    try {
      target = await Target.connect(channel);
    } catch {
      channel.close();
      return { problem: `there is no gdbserver there${output.text === "" ? "" : `: ${output.text.trim()}`}` };
    }
    const moved = entryOf(await target.about("auxv")) - entry;
    const [first] = mappings;
    const last = mappings.at(-1)!;
    const start = memory.read(first!.address, START_SIZE);
    const inProcess = await target.read(address(first!.address + moved), start.length);
    const wasRunning = await target.wasRunning();
    if (!inProcess || !Buffer.from(start).equals(inProcess)) {
      if (wasRunning) await target.detach();
      else target.kill();
      channel.close();
      return { problem: "the process is of another file" };
    }
    await target.ignoreSignals(NORMAL_SIGNALS);
    const modules = new ProcessModules(target, { path, start: first!.address + moved, end: last.address + last.size + moved, buildId: details.elf.buildId });
    const process = new Process(target, modules, await openDecoder(), output, wasRunning, target.start);
    if (!wasRunning) await process.runTo(address(entry + moved)); // before that, the system puts the libraries in memory
    output.text = ""; // only gdbserver wrote until now
    return process;
  }

  get ended(): boolean {
    return this.stop.reason.kind === "exited" || this.stop.reason.kind === "killed";
  }

  async setBreakpoint(at: Address, isOn: boolean): Promise<void> {
    if (isOn) this.breakpoints.add(at);
    else this.breakpoints.delete(at);
    await this.target.setBreakpoint(at, isOn);
  }

  async run(): Promise<void> {
    if (this.stopsAt((await this.place()).pc)) {
      await this.stepInstruction();
      if (this.stop.reason.kind !== "step") return;
    }
    if (this.isInterrupted) {
      this.stop = { ...this.stop, reason: { kind: "interrupted" } };
      return;
    }
    this.known = null;
    this.stop = await this.target.run(this.signal);
  }

  /** Runs one instruction of the thread. A call to a function of another file is one too. */
  async step(): Promise<void> {
    const from = (await this.place()).pc;
    await this.stepInstruction();
    if (this.stop.reason.kind !== "step") return;
    const { pc, stack } = await this.place();
    const file = this.modules.at(from);
    if (file === null || this.modules.at(pc) === file) return;
    const [top, instruction] = await Promise.all([this.target.read(stack, 8), this.instructionAt(from)]);
    const caller = top && address(integerOf(top));
    if (caller && this.modules.at(caller) === file && instruction?.flow.kind !== "return") await this.runTo(caller, address(stack + 8n));
  }

  /** Runs one instruction, and all that it calls. */
  async stepOver(): Promise<void> {
    const { pc, stack } = await this.place();
    const instruction = await this.instructionAt(pc);
    if (instruction?.flow.kind !== "call") return this.step();
    await this.runTo(address(pc + BigInt(instruction.size)), stack);
  }

  /** Runs until an address. `stack`: a call to the same function from inside has a lower one, and does not count. */
  async runTo(to: Address, stack: bigint | null = null): Promise<void> {
    const { thread } = this.stop;
    this.temporary = to;
    this.sendBreakpoint(to, true);
    for (;;) {
      await this.run();
      if (this.stop.reason.kind !== "breakpoint" || stack === null) break;
      const place = await this.place();
      if (place.pc !== to || (this.stop.thread === thread && place.stack >= stack)) break;
    }
    this.temporary = null;
    if (!this.ended && !this.breakpoints.has(to)) this.sendBreakpoint(to, false);
  }

  interrupt(): void {
    this.isInterrupted = true;
    this.target.interrupt();
  }

  /** What `interrupt` did is for one `resume` of the user. */
  forgetInterrupt(): void {
    this.isInterrupted = false;
  }

  /** Ends a process that gander started, and leaves any other one as it was. */
  async close(): Promise<void> {
    if (!this.ended && this.wasRunning) {
      for (const at of this.breakpoints) await this.target.setBreakpoint(at, false);
      await this.target.detach();
    } else if (!this.ended) {
      this.target.kill();
    }
    this.target.close();
  }

  registers(): Promise<RegisterValues> {
    return (this.known ??= this.target.registers());
  }

  private async instructionAt(pc: Address): Promise<Instruction | null> {
    const bytes = await this.target.read(pc, MAX_INSTRUCTION);
    return bytes && (this.decoder.load(pc, bytes).block(0)[0] ?? null);
  }

  /** A target does not run the instruction of a breakpoint, so the breakpoint has to go away for a moment. */
  private async stepInstruction(): Promise<void> {
    const { pc } = await this.place();
    const isStop = this.stopsAt(pc);
    if (isStop) this.sendBreakpoint(pc, false);
    this.known = null;
    this.stop = await this.target.step(this.stop.thread, this.signal);
    if (isStop && !this.ended) this.sendBreakpoint(pc, true);
  }

  /** Does not wait for the answer, which could take long. The target does things in order, and the next question says when it is gone. */
  private sendBreakpoint(at: Address, isOn: boolean): void {
    this.target.setBreakpoint(at, isOn).catch(() => {});
  }

  private stopsAt(at: Address): boolean {
    return this.breakpoints.has(at) || this.temporary === at;
  }

  private async place(): Promise<{ pc: Address; stack: Address }> {
    if (this.stop.place) return this.stop.place;
    const registers = await this.registers();
    return { pc: address(registerValue(registers, "rip")), stack: address(registerValue(registers, "rsp")) };
  }

  /** The signal that stopped the process, which it gets when it goes on. */
  private get signal(): number | null {
    const { reason } = this.stop;
    return reason.kind === "signal" ? reason.signal : null;
  }
}

function entryOf(auxv: Uint8Array): bigint {
  for (let at = 0; at + 16 <= auxv.length; at += 16) if (integerOf(auxv.subarray(at)) === BigInt(ENTRY)) return integerOf(auxv.subarray(at + 8));
  return 0n;
}
