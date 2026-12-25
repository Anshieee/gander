import { type RegisterValues, type Stop as TargetStop, type StopReason, Target } from "../../debugger/index.ts";
import { startEmulator } from "../../emulator/index.ts";
import type { Import } from "../../loaders/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { Argument } from "./argument.ts";
import { conventionAt } from "../inference/convention.ts";
import { prepareCall } from "./call.ts";
import { chooseFunctions } from "./choose.ts";
import { Heap } from "./heap.ts";
import { integerBytes, integerOf, readInteger } from "../run/integers.ts";
import { registerValue } from "../run/liveValues.ts";
import { ARGUMENT_SPACING, ARGUMENTS, bytesAfter, IMAGE, importIndex, isInLibc, RETURN, STACK, STACK_SIZE, startOfThreadData, THREAD } from "./layout.ts";
import type { Tools } from "./libc.ts";
import { addGoroutine, loadProgram } from "./loadProgram.ts";
import { type Continuation, type LibcCall, OutsideCalls } from "./outsideCalls.ts";
import { loadLibc, type OwnLibc } from "./ownLibc.ts";
import { replacedFunctions } from "./replaced.ts";
import type { Setting } from "./setting.ts";
import { ProgramMemory } from "./programMemory.ts";

/** Why an emulated function does not run now. */
export type EmulationStop =
  | { kind: "returned" }
  /** It needs something from another library, which is not here. */
  | { kind: "import"; import: Import; how: "call" | "data"; by?: string }
  /** `by` finds that the function wrote over the end of `size` bytes of malloc, at `address`. */
  | { kind: "writtenAfter"; address: Address; size: bigint; by: string }
  /** `by`: the function of libc that the program called, and that did it. */
  | (StopReason & { by?: string });

/** Memory that the user gave as an argument. */
export interface GivenMemory { index: number; at: Address; bytes: Uint8Array }

export interface EmulationOptions {
  /** The results that the user gives to functions and to system calls, by their name. */
  results?: ReadonlyMap<string, bigint>;
  settings?: readonly Setting[];
  /** What the function reads from the standard input. */
  input?: Uint8Array | null;
}

/** The longest time that a timer takes, 24 days. */
const MAX_TIMER = 2 ** 31 - 1;

/** One function that runs in the emulator. Addresses are those that the function sees, and `toImage` gives the ones of the file. */
export class Emulation {
  steps = 0;
  /** The user asked to stop, which must also work between two imports. */
  private isInterrupted = false;
  stop: EmulationStop = { kind: "step" };
  readonly tools: Tools;
  /** What the program can ask for, in the order of `importAddress`. The last ones are those of our libc. */
  readonly imports: readonly Import[];
  private readonly outside: OutsideCalls;
  private readonly breakpoints = new Set<Address>();

  private constructor(
    private readonly open: OpenImage, readonly target: Target, private readonly base: bigint,
    /** What the user gave. */
    readonly memory: readonly GivenMemory[],
    /** The bytes that the function can change in the image and in the thread variables, before it runs. */
    readonly writable: readonly { at: Address; bytes: Uint8Array }[],
    results: ReadonlyMap<string, bigint>,
    libc: OwnLibc, input: Uint8Array | null,
    /** The functions of the file that gander does itself. The target has a breakpoint at each one. */
    readonly replaced: ReadonlyMap<Address, Import>,
  ) {
    const isReadOnly = (at: Address) => open.image.mappings.some(({ address: first, size, permissions }) => !permissions.write && at >= first + base && at < first + base + size);
    this.tools = { memory: new ProgramMemory(target, isReadOnly), heap: new Heap(target), threadStart: startOfThreadData(open.image) };
    this.imports = [...open.image.imports, ...libc.image.imports];
    this.outside = new OutsideCalls(target, this.tools, libc, results, input);
  }

  /** Gets a function ready to run its first instruction. For one that chooses, such as `strlen` in a static program, that is the first one of the chosen function. */
  static async start(open: OpenImage, start: Address, given: readonly Argument[], { results = new Map(), settings = [], input = null }: EmulationOptions = {}): Promise<Emulation | { problem: string }> {
    const memory = given.flatMap((argument, index) => (argument.kind === "memory" ? [{ index, at: placeOf(index, argument.bytes.length), bytes: argument.bytes }] : []));
    const base = open.image.fixedAddress ? 0n : IMAGE;
    const convention = conventionAt(open, start);
    const call = prepareCall(open.signatures.at(start), given, convention, (i) => {
      const argument = given[i]!;
      return argument.kind === "address" ? argument.at + base : memory.find(({ index }) => index === i)!.at;
    });
    if ("problem" in call) return call;
    const chosen = await chooseFunctions(open, base);
    const channel = startEmulator();
    if ("problem" in channel) return channel;
    const target = await Target.connect(channel);
    const threadStart = startOfThreadData(open.image);
    const libc = await loadLibc();
    if (!(await loadProgram(open, target, base, chosen, libc))) {
      target.close();
      return { problem: "the parts of the file cannot be in memory together" };
    }
    for (const { at, bytes } of memory) {
      await target.map(at, BigInt(bytes.length), { read: true, write: true, execute: false });
      await target.write(at, Buffer.concat([bytes, bytesAfter(bytes.length)]));
    }
    if (convention.language === "Go") await addGoroutine(target);
    for (const setting of settings) {
      const bytes = setting.kind === "bytes" ? setting.bytes : integerBytes(setting.to + base);
      if (await target.write(address(setting.at + base), bytes)) continue;
      target.close();
      return { problem: `${bytes.length} bytes do not fit at ${hex(setting.at)}` };
    }
    // The address to return to is 8 bytes before a multiple of 16, as after a call.
    const entries = [RETURN, ...call.stack];
    const top = address(STACK + STACK_SIZE - 0x1000n - BigInt(Math.ceil(entries.length / 2) * 16 + Math.ceil(call.resultSize / 16) * 16) - 8n);
    await target.write(top, Buffer.concat(entries.map(integerBytes)));
    for (const [name, value] of [...call.registers, ["rsp", integerBytes(top)], ["rip", integerBytes((chosen.get(start) ?? start) + base)]] as const) await target.setRegister(name, value);
    const ranges = open.image.mappings.filter(({ permissions }) => permissions.write).map(({ address: at, size }) => ({ at: address(at + base), size }));
    if (threadStart !== null) ranges.push({ at: threadStart, size: THREAD - threadStart });
    const writable = ranges.map(async ({ at, size }) => ({ at, bytes: (await target.read(at, Number(size)))! }));
    const replaced = replacedFunctions(open, start, results.keys());
    for (const at of replaced.keys()) await target.setBreakpoint(address(at + base), true);
    return new Emulation(open, target, base, memory, await Promise.all(writable), results, libc, input, replaced);
  }

  /** The address in the file. null: it is not in the image. */
  toImage(at: bigint): Address | null {
    const found = address(at - this.base);
    return this.open.memory.mappingOf(found) ? found : null;
  }

  toProgram(at: Address): Address {
    return address(at + this.base);
  }

  /** Runs until something stops it, and does what the functions of libc would do. */
  async run(seconds: number): Promise<void> {
    this.isInterrupted = false;
    const timer = setTimeout(() => this.interrupt(), Math.min(seconds * 1000, MAX_TIMER));
    try {
      if ((await this.stopAtReplaced()) && !(await this.goOn())) return; // it stopped there at a breakpoint of the user
      do {
        this.record(await this.target.run());
        if (this.stop.kind === "breakpoint" && !(await this.isAtBreakpoint())) await this.stopAtReplaced();
        if (!(await this.goOn())) return;
      } while (!this.isInterrupted);
      this.stop = { kind: "interrupted" };
    } finally {
      clearTimeout(timer);
    }
  }

  interrupt(): void {
    this.isInterrupted = true;
    this.target.interrupt();
  }

  /** Runs one instruction. A call to a function of libc is one too. */
  async step(): Promise<void> {
    if (!(await this.runningCall()) && !(await this.stopAtReplaced())) {
      await this.recordStep(await this.target.step());
      if (!(await this.isAtBreakpoint())) await this.stopAtReplaced();
    }
    if (await this.goOn()) this.stop = { kind: "step" };
    await this.finishCall();
  }

  /** Runs until the function of our libc returns, when one runs. */
  private async finishCall(): Promise<void> {
    const call = await this.runningCall();
    if (!call) return;
    const caller = this.toImage(await readInteger(this.target, address(call.stack)));
    if (caller === null) return this.run(Infinity); // the first function ended with a jump there
    await this.runTo(caller, call.stack + 1n);
    if (this.stop.kind === "breakpoint" && (await this.place()).at === caller) this.stop = { kind: "step" };
  }

  /** Runs one instruction, and all that it calls. */
  async stepOver(): Promise<void> {
    const { at, stack } = await this.place();
    const position = at === null ? null : this.open.code.positionOf(at);
    const instruction = position === null ? undefined : this.open.code.block(position)[0];
    if (instruction?.flow.kind !== "call") return this.step();
    await this.runTo(address(at! + BigInt(instruction.size)), stack);
  }

  /** Runs until the function returns to `caller`. */
  async stepOut(caller: Address): Promise<void> {
    await this.runTo(caller, (await this.place()).stack + 1n); // the same function can also return there from a call inside this one
  }

  /** Runs until an address of the file. `stack`: a call to the same function from inside has a lower one, and does not count. */
  async runTo(to: Address, stack = 0n): Promise<void> {
    const isNew = !this.breakpoints.has(to);
    if (isNew) await this.setBreakpoint(to, true);
    for (;;) {
      await this.run(Infinity);
      if (this.stop.kind !== "breakpoint") break;
      const place = await this.place();
      if (place.at !== to || place.stack >= stack) break;
    }
    if (isNew) await this.setBreakpoint(to, false);
  }

  async setBreakpoint(at: Address, isOn: boolean): Promise<void> {
    if (isOn) this.breakpoints.add(at);
    else this.breakpoints.delete(at);
    if (!this.replaced.has(at)) await this.target.setBreakpoint(this.toProgram(at), isOn);
  }

  /** Goes back one instruction, or one call to a function of libc. */
  async stepBack(): Promise<void> {
    await this.recordStep(await this.target.stepBack());
    while ((await this.place()).isInLibc) await this.recordStep(await this.target.goBackTo(this.outside.lastStart(this.steps)! - 1));
  }

  /** Gives the result of the import or the system call that stopped the function. */
  async giveResult(result: bigint): Promise<void> {
    await this.setRegisters(await this.outside.giveResult(this.stop, result));
    this.stop = { kind: "step" };
    await this.finishCall();
  }

  /** What the program wrote for the user to read. */
  get output(): Uint8Array {
    return this.outside.output(this.steps);
  }

  /** The function of our libc that runs. null: the program runs its own code. */
  async runningCall(): Promise<LibcCall | null> {
    return this.outside.runningCall(await this.target.registers(), this.steps);
  }

  /** The registers for who looks at the code of the program: when a function of our libc runs, those that the program had when it called it. */
  async registers(): Promise<RegisterValues> {
    return (await this.runningCall())?.registers ?? this.target.registers();
  }

  /** The next instruction, in the file. null: it is not in the image. */
  private async place(): Promise<{ at: Address | null; stack: bigint; isInLibc: boolean }> {
    const registers = await this.target.registers();
    const at = registerValue(registers, "rip");
    return { at: this.toImage(at), stack: registerValue(registers, "rsp"), isInLibc: isInLibc(at) };
  }

  /** Whether the user wants to stop at the next instruction. */
  private async isAtBreakpoint(): Promise<boolean> {
    const { at } = await this.place();
    return at !== null && this.breakpoints.has(at);
  }

  /** When the next instruction is the first one of a function that gander does itself, the program is at an import. false: it is not. */
  private async stopAtReplaced(): Promise<boolean> {
    const { at } = await this.place();
    const found = at === null ? undefined : this.replaced.get(at);
    if (found) this.stop = { kind: "import", import: found, how: "call" };
    return found !== undefined;
  }

  private async setRegisters(values: Continuation): Promise<void> {
    await Promise.all(values.map(([register, value]) => this.target.setRegister(register, integerBytes(value))));
  }

  /** Does what the program asked for when it stopped. false: gander cannot, or the program did not ask for anything. */
  private async goOn(): Promise<boolean> {
    const answer = await this.outside.answer(this.stop, this.steps);
    if (answer && !("kind" in answer)) {
      await this.setRegisters(answer);
      return true;
    }
    if (answer) this.stop = answer;
    const by = this.stop.kind === "breakpoint" ? undefined : (await this.runningCall())?.import.sourceName;
    if (by !== undefined) this.stop = { by, ...this.stop } as EmulationStop;
    return false;
  }

  private record({ reason, steps }: Pick<TargetStop, "reason" | "steps">): void {
    this.steps = steps!;
    this.stop = this.describe(reason);
  }

  /** One step can get to an address without code, and only the next one would say that it is bad. */
  private async recordStep({ reason, steps }: TargetStop): Promise<void> {
    const at = integerOf((await this.target.registers()).get("rip")!);
    this.record({ steps, reason: reason.kind === "step" && (at === RETURN || importIndex(address(at)) !== null) ? { kind: "badAccess", how: "execute", address: address(at) } : reason });
  }

  private describe(reason: StopReason): EmulationStop {
    if (reason.kind !== "badAccess") return reason;
    if (reason.how === "execute" && reason.address === RETURN) return { kind: "returned" };
    const index = importIndex(reason.address);
    const found = index === null ? undefined : this.imports[index];
    return found ? { kind: "import", import: found, how: reason.how === "execute" ? "call" : "data" } : reason;
  }
}

/** The end is where the memory ends, so going one byte over it stops the program. The start is a multiple of 16, as in malloc. */
function placeOf(index: number, size: number): Address {
  const end = ARGUMENTS + BigInt(index) * ARGUMENT_SPACING + BigInt(Math.ceil(size / 0x1000) * 0x1000);
  return address(end - BigInt(Math.ceil(size / 16) * 16));
}
