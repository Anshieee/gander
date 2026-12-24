import { ConnectionEnded } from "../../debugger/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { type Argument, parseArgument, splitArguments } from "./argument.ts";
import { findPlace, meaningOf, registerValue, stopText, textIn } from "./describe.ts";
import { Emulation } from "./emulation.ts";
import { integerOf } from "./integers.ts";
import { resultText } from "./report.ts";

/** How a stopped function goes on. */
export type Resume =
  | { kind: "step" | "stepOver" | "stepBack" | "run" }
  | { kind: "runTo"; at: Address }
  /** What the import that stopped it gives back, as the user types it. */
  | { kind: "giveResult"; text: string };

/** A value with 8 bytes and what it means: a place, or the text that is there. */
export interface LiveValue { label: string; value: string; meaning: string | null; changed: boolean }

/** What the screen shows of an emulated function. */
export interface EmulationView {
  function: Address;
  /** The next instruction. null: it is not in the file. */
  at: Address | null;
  stopped: string;
  /** The import that needs a result from the user. */
  waitsFor: string | null;
  ended: boolean;
  /** null: it did not return, or it gives nothing back. */
  result: string | null;
  steps: number;
  registers: readonly LiveValue[];
  /** From the top. */
  stack: readonly LiveValue[];
}

const REGISTERS = ["rax", "rbx", "rcx", "rdx", "rsi", "rdi", "rbp", "rsp", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15"];
/** The name of each bit of eflags that code tests. */
const FLAGS: readonly [name: string, bit: number][] = [["CF", 0], ["PF", 2], ["ZF", 6], ["SF", 7], ["OF", 11]];
const VECTORS = 16;
const STACK_ENTRIES = 32;
const MAX_TEXT = 48;

/** The function that the screen emulates. There is one at a time. */
export class EmulationSession {
  private current: { emulation: Emulation; start: Address } | null = null;
  private before: ReadonlyMap<string, string> = new Map();

  constructor(private readonly open: OpenImage) {}

  /** Starts a function, in the place of the one before. `text`: the arguments as the user types them. */
  async start(start: Address, text: string): Promise<EmulationView | { problem: string }> {
    const given: Argument[] = [];
    for (const part of splitArguments(text)) {
      const argument = parseArgument(part, this.open.names);
      if ("problem" in argument) return argument;
      given.push(argument);
    }
    const emulation = await Emulation.start(this.open, start, given, new Map());
    if ("problem" in emulation) return emulation;
    this.stop();
    this.current = { emulation, start };
    this.before = new Map();
    return this.describe();
  }

  /** The function goes on, and the answer comes when it stops again. null: the emulator ended because of a bug in it. */
  async resume(how: Resume): Promise<EmulationView | { problem: string } | null> {
    try {
      return await this.goOn(how);
    } catch (error) {
      if (!(error instanceof ConnectionEnded)) throw error;
      this.stop();
      return null;
    }
  }

  private async goOn(how: Resume): Promise<EmulationView | { problem: string }> {
    const { emulation } = this.current!;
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
    this.current?.emulation.interrupt();
  }

  stop(): void {
    this.current?.emulation.target.close();
    this.current = null;
  }

  private async describe(): Promise<EmulationView> {
    const { emulation, start } = this.current!;
    const { target, stop } = emulation;
    const registers = await target.registers();
    const top = registerValue(registers, "rsp");
    const entries = await target.read(address(top), STACK_ENTRIES * 8);
    const stack = Array.from({ length: entries ? STACK_ENTRIES : 0 }, (_, i) => this.liveValue(`+${(i * 8).toString(16)}`, integerOf(entries!.subarray(i * 8))));
    const vectors = Array.from({ length: VECTORS }, (_, i) => `xmm${i}`).filter((name) => registers.get(name)!.some((byte) => byte !== 0));
    const flags = Buffer.from(registers.get("eflags")!).readUInt32LE();
    const values = [
      ...(await Promise.all(REGISTERS.map((name) => this.liveValue(name, registerValue(registers, name))))),
      { label: "flags", value: FLAGS.filter(([, bit]) => (flags >> bit) & 1).map(([name]) => name).join(" "), meaning: null },
      ...vectors.map((name) => ({ label: name, value: registers.get(name)!.toReversed().toHex(), meaning: null })),
    ];
    const { before } = this;
    this.before = new Map(values.map(({ label, value }) => [label, value]));
    return {
      function: start,
      at: await findPlace(this.open, emulation, registerValue(registers, "rip"), top),
      stopped: stopText(this.open, emulation, stop),
      waitsFor: stop.kind === "import" && stop.how === "call" ? stop.import.name : null,
      ended: stop.kind === "returned",
      result: stop.kind === "returned" ? resultText(this.open, start, emulation, registers) : null,
      steps: emulation.steps,
      registers: values.map((value) => ({ ...value, changed: before.size > 0 && before.get(value.label) !== value.value })),
      stack: (await Promise.all(stack)).map((value) => ({ ...value, changed: false })),
    };
  }

  private async liveValue(label: string, value: bigint): Promise<Omit<LiveValue, "changed">> {
    const { emulation } = this.current!;
    const meaning = meaningOf(this.open, emulation, value);
    // A name says more than the text of a string in the file, which it already is.
    const bytes = meaning === null || emulation.toImage(value) !== null ? null : await this.readText(value);
    const text = bytes && textIn(bytes);
    return { label, value: hex(value), meaning: text ? `${meaning} ${JSON.stringify(text)}` : meaning };
  }

  /** The bytes until the first zero. The memory can end before `MAX_TEXT`. */
  private async readText(value: bigint): Promise<Uint8Array | null> {
    const { target } = this.current!.emulation;
    const left = 0x1000 - Number(value % 0x1000n);
    const bytes = await target.read(address(value), Math.min(MAX_TEXT, left));
    const end = bytes?.indexOf(0) ?? -1;
    return end < 0 ? bytes : bytes!.subarray(0, end);
  }
}
