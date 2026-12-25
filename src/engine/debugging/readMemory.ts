import type { Decoder } from "../../decoder/index.ts";
import { address, hex } from "../../shared/index.ts";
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

/** The memory as text: one line with the bytes, or one for each instruction. */
export async function readMemory({ text, size: sizeText, isCode }: MemoryQuestion, process: Process, live: LiveMemory, places: ProcessPlaces, decoder: Decoder): Promise<string[]> {
  const registers = await process.registers();
  const found = findAddress(text, registers);
  if (found === null) return [`${text}: it is not a register or an address`];
  const at = address(found);
  const place = text === hex(at) ? text : `${text} = ${hex(at)}`;
  const whole = findAddress(sizeText, registers)!;
  if (whole === 0n) return [`${place}: ${sizeText} is 0`];
  const size = Number(whole > MAX_READ ? MAX_READ : whole);
  const cut = whole > MAX_READ ? ` (the first ${MAX_READ} of ${whole})` : "";
  const missing = `${text}: the process does not have these bytes at ${hex(at)}`;
  if (!isCode) {
    const bytes = await process.target.read(at, size);
    if (!bytes) return [missing];
    const letters = Buffer.from(bytes).toString("latin1").replace(/[^ -~]/g, ".");
    return [`${place}: ${bytes.toHex().replace(/(..)(?=.)/g, "$1 ")}  ${letters}${cut}`];
  }
  const rows = decodeFrom(decoder, at, await live.settle(() => live.read(at, sizeOfCode(size))), size);
  if (rows.length === 0) return [missing];
  return [`${place}, as code:`, ...rows.map(({ address, bytes, text, instruction: { flow, memory } }) => {
    const to = ("to" in flow ? flow.to : null) ?? memory;
    const name = to === null ? null : places.nameOf(to);
    return `  ${hex(address)}  ${text ?? `(${bytes.toHex()} is not code)`}${name === null || name === hex(to!) ? "" : `  ; ${name}`}`;
  })];
}
