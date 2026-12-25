import type { Decoder } from "../../decoder/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { decodeFrom, sizeOfCode } from "../code/decodeFrom.ts";
import { findAddress, isAddressText } from "../run/findAddress.ts";
import type { LiveMemory } from "../run/liveMemory.ts";
import type { ProcessPlaces } from "../run/processPlaces.ts";
import type { Process } from "./process.ts";

/** Memory that the user wants to see. `text`: such as `rsi` or `rsp+0x20`. `size`: how many bytes, or how many instructions when it is code. It can be a register too, as in `write`. */
export interface MemoryQuestion { text: string; size: string; isCode: boolean }

/** How many bytes to read when the user does not say it. */
const READ_SIZE = "32";
const MAX_READ = 4096;

/** Reads `rsi`, `rsp+0x20:8`, `rsi:rdx` or `rip:20i`. */
export function parseMemoryQuestion(question: string): MemoryQuestion | { problem: string } {
  const [, text = "", size = READ_SIZE, code] = /^([^:]+)(?::(0x[0-9a-f]+|\d+(?=i?$)|r\w+)(i)?)?$/i.exec(question) ?? [];
  if (!isAddressText(text) || !isAddressText(size)) return { problem: `${question} is not something to read. It can be rsi:32, rsi:rdx, rsp+0x20:8 or 0x7ffe10:8, or rip:20i for 20 instructions. A hexadecimal number starts with 0x` };
  if (Number(size) > MAX_READ) return { problem: `${question} is too much to read. The limit is ${MAX_READ}` };
  return { text, size, isCode: code !== undefined };
}

/** `read`: what the user asked for. Without `problem` it has `bytes`, or `code` when the question was about code. */
export interface MemoryAnswer {
  read: string;
  address: Address | null;
  bytes: Uint8Array | null;
  /** How many bytes there were, when they are more than gander reads. */
  cutFrom: bigint | null;
  code: { address: Address; instruction: string; note: string | null }[];
  problem: string | null;
}

export async function readMemory({ text, size: sizeText, isCode }: MemoryQuestion, process: Process, live: LiveMemory, places: ProcessPlaces, decoder: Decoder): Promise<MemoryAnswer> {
  const registers = await process.registers();
  const found = findAddress(text, registers);
  const nothing: MemoryAnswer = { read: text, address: null, bytes: null, cutFrom: null, code: [], problem: null };
  if (found === null) return { ...nothing, problem: "it is not a register or an address" };
  const at = address(found);
  const whole = findAddress(sizeText, registers)!;
  if (whole === 0n) return { ...nothing, address: at, problem: `${sizeText} is 0` };
  const size = Number(whole > MAX_READ ? MAX_READ : whole);
  const missing = { ...nothing, address: at, problem: "the process does not have these bytes" };
  if (!isCode) {
    const bytes = await process.target.read(at, size);
    return bytes ? { ...nothing, address: at, bytes, cutFrom: whole > MAX_READ ? whole : null } : missing;
  }
  const rows = decodeFrom(decoder, at, await live.settle(() => live.read(at, sizeOfCode(size))), size);
  if (rows.length === 0) return missing;
  return { ...nothing, address: at, code: rows.map(({ address, bytes, text, instruction: { flow, memory } }) => {
    const to = ("to" in flow ? flow.to : null) ?? memory;
    const name = to === null ? null : places.nameOf(to);
    return { address, instruction: text ?? `(${bytes.toHex()} is not code)`, note: name === null || name === hex(to!) ? null : name };
  }) };
}
