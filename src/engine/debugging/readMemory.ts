import type { Decoder } from "../../decoder/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { decodeFrom, sizeOfCode } from "../code/decodeFrom.ts";
import type { Location } from "../project/linkScope.ts";
import { findAddress, isAddressText } from "../run/findAddress.ts";
import type { LiveMemory } from "../run/liveMemory.ts";
import type { ProcessPlaces } from "../run/processPlaces.ts";
import type { Process } from "./process.ts";

/** Memory that the user wants to see. `text`: such as `rsi`, `rsp+0x20` or `counter`. `size`: how many bytes, or how many instructions when it is code. It can be a register too, as in `write`. null: the user did not say it. */
export interface MemoryRequest { text: string; size: string | null; isCode: boolean }

/** `at`: the place, when it is one of a file. The process can have the file at another address. null: `text` says it, with the registers. */
export interface MemoryQuestion extends MemoryRequest { size: string; at: Location | null }

const MAX_READ = 4096;
export const READ_EXAMPLES = "It can be rsi:32, rsi:rdx, rsp+0x20:8, counter, table+0x10:8 or 0x7ffe10:8, or rip:20i for 20 instructions. A hexadecimal number starts with 0x";

/** Reads `rsi`, `rsp+0x20:8`, `rsi:rdx`, `counter`, `shop::total:8` or `rip:20i`. */
export function parseMemoryRequest(question: string): MemoryRequest | { problem: string } {
  const [, text = "", size = null, code] = /^(.*?[^:])(?::(0x[0-9a-f]+|\d+(?=i?$)|r\w+)(i)?)?$/i.exec(question) ?? [];
  if (text.trim() === "" || /^:[^:]|[^:]:[^:]*$/.test(text) || (size !== null && !isAddressText(size))) return { problem: `${question} is not something to read. ${READ_EXAMPLES}` };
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

export async function readMemory({ text, at: place, size: sizeText, isCode }: MemoryQuestion, process: Process, live: LiveMemory, places: ProcessPlaces, decoder: Decoder): Promise<MemoryAnswer> {
  const registers = await process.registers();
  const found = place ? places.toProcess(place) : findAddress(text, registers);
  const nothing: MemoryAnswer = { read: text, address: null, bytes: null, cutFrom: null, code: [], problem: null };
  if (found === null) return { ...nothing, problem: place ? "the process does not have this file" : "it is not a register or an address" };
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
