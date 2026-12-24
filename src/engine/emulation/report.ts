import { type Address, address } from "../../shared/index.ts";
import { shapeOfTyped, sizeOfTyped } from "../inference/typed.ts";
import { describeAddress, referenceText } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import { shapeOf } from "../values/shape.ts";
import { numberText } from "../values/simpleValue.ts";
import { addressText, afterText, findPlace, offsetText, stopText } from "./describe.ts";
import type { Emulation } from "./emulation.ts";
import { integerOf } from "../run/integers.ts";
import { registerValue, textIn } from "../run/liveValues.ts";
import { bytesAfter, findChangeAfter } from "./layout.ts";

/** Something that the function did. */
export interface Effect { what: string; value: string }

const MAX_BYTES = 32;
const WORD = 8;
/** One letter is more often a small number. */
const MIN_TEXT = 2;

/** What an emulated function did until now: why it stopped, its result and the memory that it changed. */
export async function describeEmulation(open: OpenImage, start: Address, emulation: Emulation): Promise<Effect[]> {
  const registers = await emulation.target.registers();
  const effects: Effect[] = [{ what: "stopped", value: stopText(open, emulation, emulation.stop) }];
  const at = await findPlace(open, emulation, registerValue(registers, "rip"), registerValue(registers, "rsp"));
  if (at !== null) effects.push({ what: "at", value: addressText(open, emulation, emulation.toProgram(at)) });
  const result = emulation.stop.kind === "returned" ? resultText(open, start, emulation, registers) : null;
  if (result !== null) effects.push({ what: "result", value: result });
  effects.push({ what: "instructions", value: String(emulation.steps) });
  const parameters = open.signatures.at(start)?.function.parameters;
  for (const { index, at, bytes } of emulation.memory) {
    const name = parameters?.[index]?.name ?? `argument ${index + 1}`;
    const now = (await emulation.target.read(at, bytes.length + bytesAfter(bytes.length).length))!;
    effects.push(...changesOf(open, emulation, name, bytes, now.subarray(0, bytes.length)));
    const after = findChangeAfter(now.subarray(bytes.length));
    if (after >= 0) effects.push({ what: "over the end", value: `it wrote ${name}${offsetText(BigInt(bytes.length + after))}, and ${name} has ${bytes.length} bytes` });
  }
  // `free` already told about the one that stopped the function.
  for (const { address, size } of await emulation.tools.heap.findAllWrittenAfter()) {
    if (emulation.stop.kind !== "writtenAfter" || emulation.stop.address !== address) effects.push({ what: "over the end", value: afterText(addressText(open, emulation, address), size) });
  }
  return [...effects, ...(await findChanges(open, emulation))];
}

/** All of it when it is text, and only the words that changed when it is not. */
function changesOf(open: OpenImage, emulation: Emulation, name: string, before: Uint8Array, now: Uint8Array): Effect[] {
  if (Buffer.from(now).equals(before)) return [];
  const text = textIn(now);
  if (text !== null && text.length >= MIN_TEXT) return [{ what: name, value: JSON.stringify(text) }];
  const isSame = (start: number) => {
    for (let i = start; i < start + WORD; i++) if (now[i] !== before[i]) return false;
    return true;
  };
  const changes: Effect[] = [];
  for (let start = 0; start < now.length; start += WORD) {
    if (isSame(start)) continue;
    let end = start + WORD;
    while (end < now.length && end < start + MAX_BYTES && !isSame(end)) end += WORD;
    const bytes = now.subarray(start, end);
    changes.push({ what: `${name}${offsetText(BigInt(start))}`, value: bytes.length === WORD ? addressText(open, emulation, integerOf(bytes)) : bytes.toHex() });
    start = end - WORD;
  }
  return changes;
}

/** null: the function gives nothing back. */
export function resultText(open: OpenImage, start: Address, emulation: Emulation, registers: ReadonlyMap<string, Uint8Array>): string | null {
  const signature = open.signatures.at(start);
  if (signature?.function.returns === null) return null;
  const type = signature && { types: signature.types, id: signature.function.returns };
  const shape = type && shapeOfTyped(type);
  const size = Math.min(8, (type && sizeOfTyped(type)) ?? 8); // the rest of the register can have anything
  if (shape?.kind !== "number") return addressText(open, emulation, BigInt.asUintN(size * 8, registerValue(registers, "rax")));
  return numberText(shape, { bits: null }, Uint8Array.from(registers.get(shape.format === "float" ? "xmm0" : "rax")!.subarray(0, size)));
}

/** The variables of the image that have another value than when it was loaded. */
async function findChanges(open: OpenImage, emulation: Emulation): Promise<Effect[]> {
  const changes: Effect[] = [];
  for (const { address: first, bytes: before } of emulation.writable) {
    const now = (await emulation.target.read(emulation.toProgram(first), before.length))!;
    for (let i = 0; i < now.length;) {
      if (now[i] === before[i]) {
        i++;
        continue;
      }
      const at = address(first + BigInt(i));
      const variable = open.variables.at(at);
      const start = variable ? Math.max(0, Number(variable.address - first)) : i - (i % 8);
      const end = variable ? start + variable.size : start + 8;
      const bytes = now.slice(start, end);
      const shape = variable && shapeOf(open.debug.types, variable.type);
      const name = variable?.name ?? referenceText(describeAddress(open, address(first + BigInt(start))));
      const value = shape?.kind === "number" ? numberText(shape, { bits: null }, bytes) : bytes.length === 8 ? addressText(open, emulation, integerOf(bytes)) : bytesText(bytes);
      changes.push({ what: name, value });
      i = end;
    }
  }
  return changes;
}

/** Text when it is text, and the first bytes when it is not. */
function bytesText(bytes: Uint8Array): string {
  const text = textIn(bytes);
  return text === null ? `${bytes.subarray(0, MAX_BYTES).toHex()}${bytes.length > MAX_BYTES ? "..." : ""}` : JSON.stringify(text);
}
