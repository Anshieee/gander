import { connectToServer, type Output, type RegisterValues, type Stop, Target } from "../../debugger/index.ts";
import type { Instruction } from "../../decoder/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { integerOf } from "../run/integers.ts";
import { registerValue } from "../run/liveValues.ts";
import { NORMAL_SIGNALS } from "./signals.ts";

/** The type of the entry of auxv with the first instruction of the program. */
const ENTRY = 9;
/** Enough for the headers of the file and its build ID. */
const START_SIZE = 0x400;

/** A process of the open file. Addresses are those of the process, and `toImage` gives the ones of the file. */
export class Process {
  private readonly breakpoints = new Set<Address>();
  /** The end of `runTo`. */
  private temporary: Address | null = null;
  /** The user asked to stop, which must also work while the process is stopped for a moment. */
  private isInterrupted = false;
  /** Those of the last stop, because each question can take long. null: nobody asked for them. */
  private known: Promise<RegisterValues> | null = null;

  private constructor(
    private readonly open: OpenImage, readonly target: Target, private readonly base: bigint, readonly output: Output,
    /** The process ran before gander, so gander must not end it. */
    readonly wasRunning: boolean, public stop: Stop,
  ) {}

  /** `how`: `host:port`, or a command that talks with gdbserver. A program that starts now runs until its first instruction. */
  static async start(open: OpenImage, how: string): Promise<Process | { problem: string }> {
    const { entry } = open.image;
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
    const base = entryOf(await target.about("auxv")) - entry;
    const [first] = open.image.mappings;
    const start = open.memory.read(first!.address, START_SIZE);
    const inProcess = await target.read(address(first!.address + base), start.length);
    const wasRunning = await target.wasRunning();
    if (!inProcess || !Buffer.from(start).equals(inProcess)) {
      if (wasRunning) await target.detach();
      else target.kill();
      channel.close();
      return { problem: "the process is of another file" };
    }
    await target.ignoreSignals(NORMAL_SIGNALS);
    const process = new Process(open, target, base, output, wasRunning, target.start);
    if (!wasRunning) await process.runTo(entry); // before that, the system puts the libraries in memory
    output.text = ""; // only gdbserver wrote until now
    return process;
  }

  get ended(): boolean {
    return this.stop.reason.kind === "exited" || this.stop.reason.kind === "killed";
  }

  /** The address in the file. null: it is not in this file. */
  toImage(at: bigint): Address | null {
    const found = address(at - this.base);
    return this.open.memory.mappingOf(found) ? found : null;
  }

  async setBreakpoint(at: Address, isOn: boolean): Promise<void> {
    if (isOn) this.breakpoints.add(at);
    else this.breakpoints.delete(at);
    await this.target.setBreakpoint(this.toProcess(at), isOn);
  }

  async run(): Promise<void> {
    const at = this.toImage((await this.place()).pc);
    if (at !== null && this.stopsAt(at)) {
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
    const isReturn = this.instructionAt((await this.place()).pc)?.flow.kind === "return";
    await this.stepInstruction();
    if (this.stop.reason.kind !== "step" || isReturn) return;
    const { pc, stack } = await this.place();
    if (this.toImage(pc) !== null) return;
    const top = await this.target.read(stack, 8);
    const caller = top && this.toImage(integerOf(top));
    if (caller && this.open.code.positionOf(caller) !== null) await this.runTo(caller, address(stack + 8n));
  }

  /** Runs one instruction, and all that it calls. */
  async stepOver(): Promise<void> {
    const { pc, stack } = await this.place();
    const instruction = this.instructionAt(pc);
    if (instruction?.flow.kind !== "call") return this.step();
    await this.runTo(address(this.toImage(pc)! + BigInt(instruction.size)), stack);
  }

  /** Runs until an address of the file. `stack`: a call to the same function from inside has a lower one, and does not count. */
  async runTo(to: Address, stack: bigint | null = null): Promise<void> {
    const { thread } = this.stop;
    const at = this.toProcess(to);
    this.temporary = to;
    await this.target.setBreakpoint(at, true);
    for (;;) {
      await this.run();
      if (this.stop.reason.kind !== "breakpoint" || stack === null) break;
      const place = await this.place();
      if (place.pc !== at || (this.stop.thread === thread && place.stack >= stack)) break;
    }
    this.temporary = null;
    if (!this.ended && !this.breakpoints.has(to)) await this.target.setBreakpoint(at, false);
  }

  interrupt(): void {
    this.isInterrupted = true;
    this.target.interrupt();
  }

  /** Ends a process that gander started, and leaves any other one as it was. */
  async close(): Promise<void> {
    if (!this.ended && this.wasRunning) {
      for (const at of this.breakpoints) await this.target.setBreakpoint(this.toProcess(at), false);
      await this.target.detach();
    } else if (!this.ended) {
      this.target.kill();
    }
    this.target.close();
  }

  registers(): Promise<RegisterValues> {
    return (this.known ??= this.target.registers());
  }

  /** null: it is not in this file. */
  private instructionAt(pc: Address): Instruction | null {
    const at = this.toImage(pc);
    const position = at === null ? null : this.open.code.positionOf(at);
    return position === null ? null : this.open.code.block(position)[0] ?? null;
  }

  /** A target does not run the instruction of a breakpoint, so the breakpoint has to go away for a moment. */
  private async stepInstruction(): Promise<void> {
    const { pc } = await this.place();
    const at = this.toImage(pc);
    const isStop = at !== null && this.stopsAt(at);
    if (isStop) await this.target.setBreakpoint(pc, false);
    this.known = null;
    this.stop = await this.target.step(this.stop.thread, this.signal);
    if (isStop && !this.ended) await this.target.setBreakpoint(pc, true);
  }

  private stopsAt(at: Address): boolean {
    return this.breakpoints.has(at) || this.temporary === at;
  }

  private toProcess(at: Address): Address {
    return address(at + this.base);
  }

  private async place(): Promise<{ pc: Address; stack: Address }> {
    const registers = await this.registers();
    return { pc: address(registerValue(registers, "rip")), stack: address(registerValue(registers, "rsp")) };
  }

  /** What `interrupt` did is for one `resume` of the user. */
  forgetInterrupt(): void {
    this.isInterrupted = false;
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
