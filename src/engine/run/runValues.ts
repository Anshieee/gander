import type { Region } from "../../debugger/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { decodeText, describePointer, referenceText } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import type { ValuePage } from "../session/rows.ts";
import { type ValueQuestion, valuePage } from "../session/valuePage.ts";
import { integerText } from "../values/integerText.ts";
import type { ValueSource, ValueText } from "../values/valueSource.ts";
import { integerOf } from "./integers.ts";

const POINTER_SIZE = 8;
/** Looking for something that is not zero in more bytes could take seconds through a network. */
const MAX_ZEROS = 2 ** 16;

/** Where the open file is in the memory of the code that runs. */
export interface FileInRun {
  /** null: the file is not there. */
  toRun(at: Address): Address | null;
  /** null: the address is not in the file. */
  toFile(at: bigint): Address | null;
  /** What an address outside of the file is. */
  textOf(at: bigint): string;
}

/** The memory of code that does not run now. */
export interface SettledMemory {
  /** The bytes that were read already. For the others, `settle` does the work again. */
  read(at: Address, size: number): Uint8Array;
  /** Makes something out of the memory, again and again until nothing that it reads is missing. */
  settle<T>(make: (regions: readonly Region[]) => T): Promise<T>;
}

/** The variables of the open file, with the values that they have now. null: the file is not in the memory. */
export function runValuePage(open: OpenImage, memory: SettledMemory, file: FileInRun, question: ValueQuestion): Promise<ValuePage | null> {
  if (file.toRun(question.variable) === null) return Promise.resolve(null);
  const variable = { read: (at: Address, size: number) => memory.read(file.toRun(at)!, size), comments: open.edits.comments, missingAt: () => null };
  return memory.settle((regions) => ({ ...valuePage(open, new RunValues(open, memory, file, regions, variable), question), isLive: true }));
}

/** The bytes of the variable to describe. Its addresses can count from anything, such as the start of a register. */
interface VariableBytes extends Required<Pick<ValueSource, "comments" | "missingAt">> { read(at: Address, size: number): Uint8Array }

export class RunValues implements ValueSource {
  readonly maxText = 4096;
  readonly maxLooks = 500;

  constructor(private readonly open: OpenImage, private readonly memory: SettledMemory, private readonly file: FileInRun, private readonly regions: readonly Region[], private readonly variable: VariableBytes) {}

  get types() {
    return this.open.debug.types;
  }

  get comments() {
    return this.variable.comments;
  }

  read(at: Address, size: number): Uint8Array<ArrayBuffer> {
    return new Uint8Array(this.variable.read(at, size));
  }

  missingAt(at: Address): string | null {
    return this.variable.missingAt(at);
  }

  isZero(at: Address, size: number): boolean {
    if (size > MAX_ZEROS) return false;
    const bytes = this.read(at, size);
    return bytes.length === size && bytes.every((byte) => byte === 0);
  }

  describePointer(at: Address, isText: boolean): ValueText {
    const value = this.pointerAt(at);
    if (value === null || !this.regions.some(({ start, end }) => value >= start && value < end)) return { kind: "number", text: integerText(value ?? 0n), to: null };
    const to = this.file.toFile(value);
    const reference = to === null ? null : describePointer(this.open, to);
    // The program can write another text where the file has one.
    const text = isText && (!reference || reference.kind === "address" || reference.kind === "inside" || reference.kind === "string") ? this.textAt(value) : null;
    const place = to === null ? { to, inRun: hex(value) } : { to };
    if (text !== null) return { kind: "string", text, ...place };
    if (!reference) return { kind: "address", text: this.file.textOf(value), ...place };
    return reference.kind === "string" ? { kind: "address", text: hex(to!), ...place } : { kind: reference.kind, text: referenceText(reference), ...place };
  }

  readText(at: Address, count: number): ValueText | null {
    const value = this.pointerAt(at);
    if (value === null || count === 0) return null;
    const size = Math.min(count, this.maxText);
    const bytes = this.memory.read(address(value), size);
    const text = bytes.length === size ? decodeText(bytes) : null;
    const to = this.file.toFile(value);
    return text === null ? null : { kind: "string", text, to, ...(to === null && { inRun: hex(value) }) };
  }

  private pointerAt(at: Address): bigint | null {
    const bytes = this.read(at, POINTER_SIZE);
    return bytes.length < POINTER_SIZE ? null : integerOf(bytes);
  }

  /** null: there is no text with an end. */
  private textAt(at: bigint): string | null {
    const bytes = this.memory.read(address(at), this.maxText);
    const end = bytes.indexOf(0);
    return end < 0 ? null : decodeText(bytes.subarray(0, end));
  }
}
