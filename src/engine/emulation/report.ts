import { type Address, address } from "../../shared/index.ts";
import { conventionAt } from "../inference/convention.ts";
import { nameOfRegister } from "../inference/variables.ts";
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
/** Of a string that the function gives back. */
const MAX_TEXT = 200n;
/** One letter is more often a small number. */
const MIN_TEXT = 2;

/** What an emulated function did until now: why it stopped, its result and the memory that it changed. */
export async function describeEmulation(open: OpenImage, start: Address, emulation: Emulation): Promise<Effect[]> {
  const registers = await emulation.target.registers();
  const effects: Effect[] = [{ what: "stopped", value: stopText(open, emulation, emulation.stop) }];
  const at = await findPlace(open, emulation, registerValue(registers, "rip"), registerValue(registers, "rsp"));
  if (at !== null) effects.push({ what: "at", value: addressText(open, emulation, emulation.toProgram(at)) });
  const result = emulation.stop.kind === "returned" ? await resultText(open, start, emulation, registers) : null;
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

/** The result, or all of them with their names, as in `n: 3, err.tab: 0`. null: the function gives nothing back, or nobody knows where. */
export async function resultText(open: OpenImage, start: Address, emulation: Emulation, registers: ReadonlyMap<string, Uint8Array>): Promise<string | null> {
  const signature = open.signatures.at(start);
  const convention = conventionAt(open, start);
  if (!signature) return convention.result === null ? null : addressText(open, emulation, registerValue(registers, nameOfRegister(convention.result)));
  const { returns, results } = signature.function;
  const placed = convention.allResultsOf(signature);
  const texts: string[] = [];
  for (let i = 0; i < placed.length; i++) {
    const { place, name, type } = placed[i]!;
    const own = name?.replace(/^(~r\d+)?\.?/, ""); // Go gives the name ~r0 to a result without one
    const add = (text: string, own?: string) => texts.push(own ? `${own}: ${text}` : text);
    const shape = type && shapeOfTyped(type);
    const whole = (type && sizeOfTyped(type)) ?? WORD;
    if ("stack" in place) {
      const found = await emulation.target.read(address(registerValue(registers, "rsp") + BigInt(place.stack)), Math.min(whole, MAX_BYTES + 1));
      const bytes = found && Uint8Array.from(found);
      add(!bytes ? "(not in the stack)" : shape?.kind === "number" ? numberText(shape, { bits: null }, bytes) : shape?.kind === "pointer" ? addressText(open, emulation, integerOf(bytes)) : bytesText(bytes), own);
      continue;
    }
    if ("vector" in place) {
      const size = shape?.kind === "number" && shape.format === "float" ? Math.min(WORD, whole) : whole > WORD ? WORD : WORD / 2; // a part of a complex number
      add(numberText({ kind: "number", name: "", format: "float", size: BigInt(size) }, { bits: null }, Uint8Array.from(registers.get(`xmm${place.vector}`)!.subarray(0, size))), own);
      continue;
    }
    const register = nameOfRegister(place.register);
    const value = registerValue(registers, register);
    const next = placed[i + 1];
    // A string of Go has no zero at its end, so its pointer alone would show also the text after it.
    if (convention.language === "Go" && name?.endsWith(".str") && next?.name === `${name.slice(0, -4)}.len` && "register" in next.place) {
      const length = registerValue(registers, nameOfRegister(next.place.register));
      const text = await emulation.target.read(address(value), Number(length < MAX_TEXT ? length : MAX_TEXT));
      if (text || length === 0n) {
        add(`${JSON.stringify(new TextDecoder().decode(text ?? new Uint8Array()))}${length > MAX_TEXT ? "..." : ""}`, own!.replace(/\.?str$/, ""));
        i++;
        continue;
      }
    }
    const size = Math.min(WORD, whole); // the rest of the register can have anything
    add(shape?.kind === "number" ? numberText(shape, { bits: null }, Uint8Array.from(registers.get(register)!.subarray(0, size))) : addressText(open, emulation, BigInt.asUintN(size * 8, value)), own);
  }
  const isUnknown = convention.language === "C" ? returns !== null && placed.length === 0 : results.some(({ type }) => type === null || sizeOfTyped({ types: signature.types, id: type }) === null);
  if (isUnknown) texts.push("(gander cannot tell the value of this type)");
  return texts.length === 0 ? null : texts.join(", ");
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
