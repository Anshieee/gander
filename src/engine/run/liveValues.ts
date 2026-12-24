import type { RegisterValues } from "../../debugger/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { decodeText } from "../listing/reference.ts";
import { integerOf } from "./integers.ts";
import type { MemorySource } from "./pageMemory.ts";
import type { LiveValue } from "./run.ts";

export const REGISTERS = ["rax", "rbx", "rcx", "rdx", "rsi", "rdi", "rbp", "rsp", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15"];
/** The name of each bit of eflags that code tests. */
const FLAGS: readonly [name: string, bit: number][] = [["CF", 0], ["PF", 2], ["ZF", 6], ["SF", 7], ["OF", 11]];
const VECTORS = 16;
const STACK_ENTRIES = 32;
/** How many bytes of the stack to describe. */
export const STACK_SIZE = STACK_ENTRIES * 8;
const MAX_TEXT = 48;

/** `text`: the memory at the value can have text that is worth showing. */
export interface Meaning { name: string | null; text: boolean }

/** Describes the registers and the stack each time that code stops, and says which registers changed. */
export class LiveValues {
  private before: ReadonlyMap<string, string> = new Map();

  constructor(private readonly source: MemorySource, private readonly meaningOf: (value: bigint) => Meaning) {}

  /** `readStack` gives the bytes at the top of the stack. */
  async describe(registers: RegisterValues, readStack: (top: Address) => Uint8Array | null | Promise<Uint8Array | null>): Promise<{ registers: LiveValue[]; stack: LiveValue[] }> {
    const entries = await readStack(address(registerValue(registers, "rsp")));
    const words = Array.from({ length: Math.floor((entries?.length ?? 0) / 8) }, (_, i) => this.valueOf(`+${(i * 8).toString(16)}`, integerOf(entries!.subarray(i * 8))));
    const vectors = Array.from({ length: VECTORS }, (_, i) => `xmm${i}`).filter((name) => registers.get(name)?.some((byte) => byte !== 0));
    const flags = Buffer.from(registers.get("eflags")!).readUInt32LE();
    const general = REGISTERS.map((name) => this.valueOf(name, registerValue(registers, name)));
    const [known, stack] = await Promise.all([Promise.all(general), Promise.all(words)]); // together, or an end of the connection in the second one has nobody to catch it
    const values = [
      ...known,
      { label: "flags", value: FLAGS.filter(([, bit]) => (flags >> bit) & 1).map(([name]) => name).join(" "), meaning: null },
      ...vectors.map((name) => ({ label: name, value: registers.get(name)!.toReversed().toHex(), meaning: null })),
    ];
    const { before } = this;
    this.before = new Map(values.map(({ label, value }) => [label, value]));
    return {
      registers: values.map((value) => ({ ...value, changed: before.size > 0 && before.get(value.label) !== value.value })),
      stack: stack.map((value) => ({ ...value, changed: false })),
    };
  }

  private async valueOf(label: string, value: bigint): Promise<Omit<LiveValue, "changed">> {
    const meaning = this.meaningOf(value);
    const bytes = meaning.text ? await this.readText(value) : null;
    const text = bytes && textIn(bytes);
    return { label, value: hex(value), meaning: text ? [meaning.name ?? "", JSON.stringify(text)].join(" ").trim() : meaning.name };
  }

  /** The bytes until the first zero. The memory can end before `MAX_TEXT`. */
  private async readText(value: bigint): Promise<Uint8Array | null> {
    const left = 0x1000 - Number(value % 0x1000n);
    const bytes = await this.source.read(address(value), Math.min(MAX_TEXT, left));
    const end = bytes?.indexOf(0) ?? -1;
    return end < 0 ? bytes : bytes!.subarray(0, end);
  }
}

/** The text of the zero-terminated bytes. null: they are not text. */
export function textIn(bytes: Uint8Array): string | null {
  const end = bytes.findLastIndex((byte) => byte !== 0) + 1;
  return end > 0 ? decodeText(bytes.subarray(0, end)) : null;
}

export const registerValue = (registers: RegisterValues, name: string): bigint => integerOf(registers.get(name)!);
