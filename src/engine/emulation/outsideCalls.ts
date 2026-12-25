import type { RegisterValues, Target } from "../../debugger/index.ts";
import type { Import } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import { systemCallName } from "../debugging/systemCalls.ts";
import { readInteger } from "../run/integers.ts";
import { registerValue } from "../run/liveValues.ts";
import type { EmulationStop } from "./emulation.ts";
import { WrittenAfter } from "./heap.ts";
import { importIndex, isInLibc, LIBC } from "./layout.ts";
import { simulate, type Tools } from "./libc.ts";
import type { OwnLibc } from "./ownLibc.ts";
import { BadAccess } from "./programMemory.ts";
import { answerSystemCall, type System } from "./systemCalls.ts";

/** A function of our libc that runs. `registers`: those that the program had when it called it, and `steps`, how many instructions it ran before. */
export interface LibcCall { import: Import; registers: RegisterValues; stack: bigint; steps: number }

/** The registers that the program needs to go on. */
export type Continuation = readonly (readonly [name: string, value: bigint])[];

/** The size of the instruction `syscall`. */
const SYSTEM_CALL_SIZE = 2n;

/** What the program calls and is not in its file: the functions of other libraries, and the system. */
export class OutsideCalls {
  /** Those that did not return, from the first one. */
  private running: LibcCall[] = [];
  /** How many instructions ran before each call to our libc, in order. */
  private starts: number[] = [];
  /** What the program read of `input`, and what it wrote. */
  private taken: { steps: number; size: number }[] = [];
  private written: { steps: number; bytes: Uint8Array }[] = [];

  constructor(
    private readonly target: Target, private readonly tools: Tools, private readonly libc: OwnLibc,
    /** What the user gives as the result of a function or of a system call, by its name. */
    private readonly results: ReadonlyMap<string, bigint>,
    /** What the program reads from its standard input. null: the user did not say it. */
    private readonly input: Uint8Array | null,
  ) {}

  /** What the program wrote for the user to read, after so many instructions. */
  output(steps: number): Uint8Array {
    return Buffer.concat(this.written.filter((part) => part.steps <= steps).map(({ bytes }) => bytes));
  }

  /** Does what the program asks at a stop, or starts the function of our libc that does it. null: gander cannot. */
  async answer(stop: EmulationStop, steps: number): Promise<Continuation | EmulationStop | null> {
    if (stop.kind !== "systemCall" && (stop.kind !== "import" || stop.how !== "call")) return null;
    const registers = await this.target.registers();
    if (stop.kind === "systemCall") return this.answerSystem(registers, steps);
    const { name } = stop.import;
    const [a, b, c, d] = ["rdi", "rsi", "rdx", "rcx"].map((register) => registerValue(registers, register)) as [bigint, bigint, bigint, bigint];
    try {
      const result = this.results.get(name) ?? (await simulate(name, this.tools, [a, b, c, d]));
      if (result !== null) return this.returnWith(result, registers);
    } catch (error) {
      if (error instanceof WrittenAfter) return { kind: "writtenAfter", address: error.address, size: error.size, by: name };
      if (!(error instanceof BadAccess)) throw error;
      return { kind: "badAccess", how: error.how, address: error.address, by: name };
    }
    const own = this.libc.functions.get(name);
    if (own === undefined) return null;
    this.start({ import: stop.import, registers, stack: registerValue(registers, "rsp"), steps });
    return [["rip", own + LIBC]];
  }

  /** Goes on from the import or the system call where the program is, with a result. */
  async giveResult(stop: EmulationStop, result: bigint): Promise<Continuation> {
    const registers = await this.target.registers();
    return stop.kind === "systemCall" ? afterSystemCall(result, registers) : this.returnWith(result, registers);
  }

  /** The function of our libc that the program called and that runs now, also when it called something else. null: the program runs its own code. */
  async runningCall(registers: RegisterValues, steps: number): Promise<LibcCall | null> {
    const [at, stack] = [registerValue(registers, "rip"), registerValue(registers, "rsp")];
    const isInside = isInLibc(at) || (importIndex(address(at)) !== null && isInLibc(await readInteger(this.target, address(stack))));
    return isInside ? this.running.findLast((call) => call.stack >= stack && call.steps <= steps) ?? null : null;
  }

  /** How many instructions ran before the last call to our libc at a moment. */
  lastStart(steps: number): number | null {
    return this.starts.findLast((start) => start <= steps) ?? null;
  }

  private start(call: LibcCall): void {
    // One that returned has its place in the stack free, and the program can also have gone back.
    this.running = [...this.running.filter(({ stack, steps }) => stack > call.stack && steps <= call.steps), call];
    while (this.starts.length > 0 && this.starts.at(-1)! >= call.steps) this.starts.pop();
    this.starts.push(call.steps);
  }

  private async answerSystem(registers: RegisterValues, steps: number): Promise<Continuation | null> {
    const { name, values: [a, b, c] } = systemCallOf(registers);
    // The program can have gone back.
    this.written = this.written.filter((part) => part.steps < steps);
    this.taken = this.taken.filter((part) => part.steps < steps);
    const system: System = {
      memory: this.tools.memory,
      write: (bytes) => this.written.push({ steps, bytes }),
      read: (count) => {
        if (!this.input) return null;
        const start = this.taken.reduce((sum, { size }) => sum + size, 0);
        const bytes = this.input.subarray(start, start + Number(count));
        this.taken.push({ steps, size: bytes.length });
        return bytes;
      },
    };
    const result = this.results.get(name) ?? (await answerSystemCall(name, system, [a, b, c]));
    return result === null ? null : afterSystemCall(result, registers);
  }

  private async returnWith(result: bigint, registers: RegisterValues): Promise<Continuation> {
    const stack = registerValue(registers, "rsp");
    return [["rax", result], ["rsp", stack + 8n], ["rip", await readInteger(this.target, address(stack))]];
  }
}

const afterSystemCall = (result: bigint, registers: RegisterValues): Continuation => [["rax", result], ["rip", registerValue(registers, "rip") + SYSTEM_CALL_SIZE]];

/** The system call that the registers ask for. */
export function systemCallOf(registers: RegisterValues): { name: string; values: readonly [bigint, bigint, bigint] } {
  return { name: systemCallName(Number(registerValue(registers, "rax"))), values: [registerValue(registers, "rdi"), registerValue(registers, "rsi"), registerValue(registers, "rdx")] };
}
