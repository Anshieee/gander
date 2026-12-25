import type { Decoder } from "../../decoder/index.ts";
import { address, hex } from "../../shared/index.ts";
import { decodeFrom, sizeOfCode } from "../code/decodeFrom.ts";
import { findAddress } from "../run/findAddress.ts";
import type { LiveMemory } from "../run/liveMemory.ts";
import type { ProcessPlaces } from "../run/processPlaces.ts";
import type { Process } from "./process.ts";

/** Memory that the user wants to see. `text`: such as `rsi` or `rsp+0x20`. `size`: how many bytes, or how many instructions when it is code. */
export interface MemoryQuestion { text: string; size: number; isCode: boolean }

/** The memory as text: one line with the bytes, or one for each instruction. */
export async function readMemory({ text, size, isCode }: MemoryQuestion, process: Process, live: LiveMemory, places: ProcessPlaces, decoder: Decoder): Promise<string[]> {
  const found = findAddress(text, await process.registers());
  if (found === null) return [`${text}: it is not a register or an address`];
  const at = address(found);
  const place = text === hex(at) ? text : `${text} = ${hex(at)}`;
  const missing = `${text}: the process does not have these bytes at ${hex(at)}`;
  if (!isCode) {
    const bytes = await process.target.read(at, size);
    if (!bytes) return [missing];
    const letters = Buffer.from(bytes).toString("latin1").replace(/[^ -~]/g, ".");
    return [`${place}: ${bytes.toHex().replace(/(..)(?=.)/g, "$1 ")}  ${letters}`];
  }
  const rows = decodeFrom(decoder, at, await live.settle(() => live.read(at, sizeOfCode(size))), size);
  if (rows.length === 0) return [missing];
  return [`${place}, as code:`, ...rows.map(({ address, bytes, text, instruction: { flow, memory } }) => {
    const to = ("to" in flow ? flow.to : null) ?? memory;
    const name = to === null ? null : places.nameOf(to);
    return `  ${hex(address)}  ${text ?? `(${bytes.toHex()} is not code)`}${name === null || name === hex(to!) ? "" : `  ; ${name}`}`;
  })];
}
