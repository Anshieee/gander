import { type Connected, connectToServer, numberOf, type ProcessRegions, type QemuProgram, type Region, type RegisterValues, startQemu, type Stop, Target } from "../../debugger/index.ts";
import { type Decoder, type Instruction, openDecoder } from "../../decoder/index.ts";
import { type Address, address, endsSoon } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { entryOf } from "./auxv.ts";
import { registerValue } from "../run/liveValues.ts";
import type { Condition } from "./condition.ts";
import { ProcessModules } from "./modules.ts";
import { NORMAL_SIGNALS, TRAP } from "./signals.ts";
import { whenEnded } from "./whenEnded.ts";

/** Enough for the headers of the file and its build ID. */
const START_SIZE = 0x400;
const MAX_INSTRUCTION = 15;
/** For a server that does not end, in milliseconds. */
const MAX_WAIT = 1000;
/** The server says that the program ended before all that the program wrote is here. Not every server ends with it. */
const LAST_OUTPUT_WAIT = 300;

/** A process of the open file. All its addresses are those that the process sees. */
export class Process {
  private readonly breakpoints = new Set<Address>();
  private regionList: ProcessRegions | null = null;
  /** The end of `runTo`. */
  private temporary: Address | null = null;
  /** The thread that the user looks at and steps. null: the one that stopped. */
  private selected: string | null = null;
  /** The signals that stopped threads, which get them when they go on. */
  private readonly signals = new Map<string, number>();
  /** Where threads stopped. A breakpoint there does not stop them again when the process goes on. */
  private readonly places = new Map<string | null, Address>();
  /** Where the threads were that another one interrupted in the middle of a step. They stop once more, there or after the instruction. */
  private readonly unfinished = new Map<string | null, Address>();
  /** Which stops at breakpoints the user wants. null: all of them. */
  condition: Condition | null = null;
  /** How many stops `condition` did not want. */
  skipped = 0;
  /** The user asked to stop, which must also work while the process is stopped for a moment. */
  private isInterrupted = false;
  /** Those of the active thread, because each question can take long. null: nobody asked for them. */
  private known: Promise<RegisterValues> | null = null;

  private constructor(
    readonly target: Target, readonly modules: ProcessModules, private readonly decoder: Decoder, private readonly connected: Connected,
    /** The process ran before gander, so gander must not end it. */
    readonly wasRunning: boolean, public stop: Stop,
  ) {}

  /** `path`: the one of the open file. `server`: `host:port`, a command that talks with gdbserver, or what QEMU has to run. `say`: gets what takes long. A program that starts now runs until its first instruction. */
  static async start({ image, memory }: OpenImage, path: string, server: string | QemuProgram, say: (text: string) => void): Promise<Process | { problem: string }> {
    const { entry, mappings, details } = image;
    if (entry === null) return { problem: "only a program can run, and this file has no entry point" };
    const connected = await (typeof server === "string" ? connectToServer(server) : startQemu(server, say));
    if ("problem" in connected) return connected;
    const { channel, output } = connected;
    let target: Target;
    try {
      target = await Target.connect(channel);
    } catch {
      channel.close();
      return { problem: `there is no debugger there${output.text === "" ? "" : `: ${output.text.trim()}`}` };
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
    const process = new Process(target, modules, await openDecoder(), connected, wasRunning, target.start);
    await process.stopped(target.start);
    const ready = address(entry + moved);
    // Before its first instruction, the loader puts the libraries in memory. A static program is there already.
    if (!wasRunning && (await process.place()).pc !== ready) await process.runTo(ready);
    if (process.ended) {
      await process.close();
      return { problem: `the program ended before its first instruction${output.text === "" ? "" : `: ${output.text.trim()}`}` };
    }
    if (typeof server === "string") output.text = ""; // gdbserver wrote it, and not the program
    return process;
  }

  /** Gives each process that the program makes with `fork`, as soon as it is there. It waits until it is told to go on, with the breakpoints of this one. null: it ended before. */
  onFork(listener: (made: Promise<Process | null>) => void): void {
    this.connected.onFork = (connected) => listener(this.fork(connected).catch(whenEnded(null)));
  }

  private async fork(connected: Connected): Promise<Process> {
    const target = await Target.connect(connected.channel);
    await target.ignoreSignals(NORMAL_SIGNALS);
    const made = new Process(target, new ProcessModules(target, this.modules.list[0]!), this.decoder, connected, false, target.start);
    made.condition = this.condition;
    await made.stopped(target.start);
    for (const at of this.breakpoints) await made.setBreakpoint(at, true);
    return made;
  }

  /** The last thing that the process wrote. */
  get output(): string {
    return this.connected.output.text;
  }

  get ended(): boolean {
    return this.stop.reason.kind === "exited" || this.stop.reason.kind === "killed";
  }

  async setBreakpoint(at: Address, isOn: boolean): Promise<void> {
    if (isOn) this.breakpoints.add(at);
    else this.breakpoints.delete(at);
    await this.target.setBreakpoint(at, isOn);
  }

  /** Runs until something stops the process that the user wants to know about. */
  async run(): Promise<void> {
    while (!(await this.goOn()) || !(await this.isWanted()));
  }

  private async isWanted(): Promise<boolean> {
    const { reason } = this.stop;
    if (reason.kind === "signal") return !NORMAL_SIGNALS.includes(reason.signal); // not every target passes them without a stop
    if (reason.kind !== "breakpoint" || this.temporary !== null || this.condition === null) return true;
    const isWanted = await this.condition(await this.registers(), (at, size) => this.target.read(at, size));
    if (!isWanted) this.skipped++;
    return isWanted;
  }

  /** false: nothing happened that the user wants to know, and it has to go on again. */
  private async goOn(): Promise<boolean> {
    for (const [thread, pc] of [...this.places]) if (this.stopsAt(pc)) {
      await this.stepInstruction(thread, pc);
      if (this.stop.reason.kind !== "step") return true;
      if (this.stop.thread !== thread) return this.explain();
    }
    if (this.isInterrupted) {
      this.stop = { ...this.stop, reason: { kind: "interrupted" } };
      return true;
    }
    const signals = new Map(this.signals);
    this.signals.clear();
    this.places.clear();
    await this.stopped(await this.target.run(signals));
    return this.stop.reason.kind !== "step" || this.explain();
  }

  /** Finds why the process stopped, when the target did not say it. false: it is about an old step. */
  private async explain(): Promise<boolean> {
    const { thread } = this.stop;
    const { pc } = await this.place();
    const before = this.unfinished.get(thread);
    this.unfinished.delete(thread);
    if (before === pc) return false; // it did not run its instruction, and the user knows this stop already
    if (this.stopsAt(pc)) this.stop = { ...this.stop, reason: { kind: "breakpoint" } };
    else if (this.isInterrupted) this.stop = { ...this.stop, reason: { kind: "interrupted" } };
    else if (before !== undefined) return false;
    else this.stop = { ...this.stop, reason: { kind: "signal", signal: TRAP } }; // the program has its own `int3`. It does not get the signal, as in gdb
    return true;
  }

  /** Runs one instruction of the active thread, also when it leaves its file. */
  async step(): Promise<void> {
    await this.stepInstruction(this.thread, (await this.place()).pc);
  }

  /** Runs until the function of the active thread returns to `caller`. */
  async stepOut(caller: Address): Promise<void> {
    const { stack } = await this.place();
    await this.runTo(caller, stack + 1n); // the same function can also return there from a call inside this one
  }

  /** Makes another thread the active one, until the process runs. false: it is gone. */
  async select(thread: string): Promise<boolean> {
    if (!(await this.target.select(thread))) return false;
    this.selected = thread === this.stop.thread ? null : thread;
    this.known = null;
    return true;
  }

  /** The active thread. null: the target does not say which one stopped. */
  get thread(): string | null {
    return this.selected ?? this.stop.thread;
  }

  /** Where the active thread is, when nobody has to ask for it. */
  get knownPlace(): Stop["place"] {
    return this.selected === null ? this.stop.place : null;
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
    const { thread } = this;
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
    if (this.connected.interrupt) this.connected.interrupt();
    else this.target.interrupt();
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
    await endsSoon(this.connected.ended, MAX_WAIT); // the last output can come late
  }

  /** Leaves a server that does not answer, for example because it only looks at the connection when the process stops. */
  abandon(): void {
    this.target.close();
  }

  /** The memory that the process has now. Empty: the target does not say it. */
  async regions(): Promise<readonly Region[]> {
    this.regionList ??= this.target.regionsOf(numberOf(this.stop.thread ?? "0")); // any thread of the process has the same memory
    return (await this.regionList.read()) ?? [];
  }

  registers(): Promise<RegisterValues> {
    return (this.known ??= this.target.registers());
  }

  private async instructionAt(pc: Address): Promise<Instruction | null> {
    const bytes = await this.target.read(pc, MAX_INSTRUCTION);
    return bytes && (this.decoder.load(pc, bytes).block(0)[0] ?? null);
  }

  /** Most targets do not run the instruction of a breakpoint, so the breakpoint has to go away for a moment. */
  private async stepInstruction(thread: string | null, pc: Address): Promise<void> {
    const isStop = this.stopsAt(pc) && !this.target.stepsBreakpoints;
    if (isStop) this.sendBreakpoint(pc, false);
    const signal = this.signals.get(thread ?? "") ?? null;
    this.signals.delete(thread ?? "");
    this.places.delete(thread);
    await this.stopped(await this.target.step(thread, signal));
    if (this.stop.thread === thread) this.unfinished.delete(thread);
    else this.unfinished.set(thread, pc);
    if (isStop && !this.ended) this.sendBreakpoint(pc, true);
  }

  private async stopped(stop: Stop): Promise<void> {
    this.stop = stop;
    this.selected = null;
    this.known = null;
    if (this.ended) {
      // Others can go on and write for a long time, and who follows them reads the output at the end.
      if (!this.connected.onFork) await endsSoon(this.connected.ended, LAST_OUTPUT_WAIT);
    } else this.places.set(stop.thread, (await this.place()).pc);
    if (stop.reason.kind === "signal" && stop.thread !== null) this.signals.set(stop.thread, stop.reason.signal);
  }

  /** Does not wait for the answer, which could take long. The target does things in order, and the next question says when it is gone. */
  private sendBreakpoint(at: Address, isOn: boolean): void {
    this.target.setBreakpoint(at, isOn).catch(() => {});
  }

  private stopsAt(at: Address): boolean {
    return this.breakpoints.has(at) || this.temporary === at;
  }

  private async place(): Promise<{ pc: Address; stack: Address }> {
    if (this.knownPlace) return this.knownPlace;
    const registers = await this.registers();
    return { pc: address(registerValue(registers, "rip")), stack: address(registerValue(registers, "rsp")) };
  }
}
