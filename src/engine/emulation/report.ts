import { type Address, address } from "../../shared/index.ts";
import { conventionAt } from "../inference/convention.ts";
import { nameOfRegister } from "../inference/variables.ts";
import { shapeOfTyped, sizeOfTyped } from "../inference/typed.ts";
import type { OpenImage } from "../openImage.ts";
import { type Shape, shapeOf } from "../values/shape.ts";
import { numberText } from "../values/simpleValue.ts";
import { addressText, afterText, findPlace, meaningOf, offsetText, stopText } from "./describe.ts";
import type { Emulation } from "./emulation.ts";
import { integerOf } from "../run/integers.ts";
import { registerValue, textIn } from "../run/liveValues.ts";
import { bytesAfter, findChangeAfter } from "./layout.ts";
import { threadVariableAt } from "./threadVariables.ts";

/** Memory with another value than before, such as `req->len`. */
export interface Change { what: string; value: string }

export interface EmulationReport {
  stopped: string;
  /** null: it did not stop in the code of the image. */
  where: string | null;
  /** What it wrote for the user to read, such as with printf. null: nothing. */
  output: string | null;
  /** null: it did not return, or it gives nothing back. */
  result: string | null;
  instructions: number;
  changes: Change[];
  /** What it wrote after the end of the memory that it got. */
  overTheEnd: string[];
}

const MAX_BYTES = 32;
const WORD = 8;
/** Of a string that the function gives back. */
const MAX_TEXT = 200n;
/** One letter is more often a small number. */
const MIN_TEXT = 2;

/** What the program wrote, in the encoding of a terminal. null: nothing. */
export const outputText = ({ output }: Emulation): string | null => (output.length === 0 ? null : new TextDecoder().decode(output));

/** What an emulated function did until now: why it stopped, its result and the memory that it changed. */
export async function describeEmulation(open: OpenImage, start: Address, emulation: Emulation): Promise<EmulationReport> {
  const registers = await emulation.registers();
  const changes: Change[] = [];
  const overTheEnd: string[] = [];
  const at = await findPlace(open, emulation, registerValue(registers, "rip"), registerValue(registers, "rsp"));
  const result = emulation.stop.kind === "returned" ? await resultText(open, start, emulation, registers) : null;
  const parameters = open.signatures.at(start)?.function.parameters;
  for (const { index, at, bytes } of emulation.memory) {
    const name = parameters?.[index]?.name ?? `argument ${index + 1}`;
    const now = (await emulation.target.read(at, bytes.length + bytesAfter(bytes.length).length))!;
    changes.push(...changesOf(open, emulation, name, bytes, now.subarray(0, bytes.length)));
    const after = findChangeAfter(now.subarray(bytes.length));
    if (after >= 0) overTheEnd.push(`it wrote ${name}${offsetText(BigInt(bytes.length + after))}, and ${name} has ${bytes.length} bytes`);
  }
  // `free` already told about the one that stopped the function.
  for (const { address, size } of await emulation.tools.heap.findAllWrittenAfter()) {
    if (emulation.stop.kind !== "writtenAfter" || emulation.stop.address !== address) overTheEnd.push(afterText(addressText(open, emulation, address), size));
  }
  changes.push(...(await findChanges(open, emulation)));
  return {
    stopped: await stopText(open, emulation, at), where: at && addressText(open, emulation, emulation.toProgram(at)),
    output: outputText(emulation), result, instructions: emulation.steps, changes, overTheEnd,
  };
}

/** All of it when it is text, and only the words that changed when it is not. */
function changesOf(open: OpenImage, emulation: Emulation, name: string, before: Uint8Array, now: Uint8Array): Change[] {
  if (Buffer.from(now).equals(before)) return [];
  const text = textIn(now);
  if (text !== null && text.length >= MIN_TEXT) return [{ what: name, value: JSON.stringify(text) }];
  const isSame = (start: number) => {
    for (let i = start; i < start + WORD; i++) if (now[i] !== before[i]) return false;
    return true;
  };
  const changes: Change[] = [];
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
  if (!signature) return convention.result === null ? null : pointerText(open, emulation, registerValue(registers, nameOfRegister(convention.result)));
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
    add(shape?.kind === "number" ? numberText(shape, { bits: null }, Uint8Array.from(registers.get(register)!.subarray(0, size))) : await pointerText(open, emulation, BigInt.asUintN(size * 8, value)), own);
  }
  const isUnknown = convention.language === "C" ? returns !== null && placed.length === 0 : results.some(({ type }) => type === null || sizeOfTyped({ types: signature.types, id: type }) === null);
  if (isUnknown) texts.push("(gander cannot tell the value of this type)");
  return texts.length === 0 ? null : texts.join(", ");
}

/** An address, and the text there when the function made it in memory of malloc: `0x7f8000000ff0 (malloc) "hello"`. */
async function pointerText(open: OpenImage, emulation: Emulation, value: bigint): Promise<string> {
  const address = addressText(open, emulation, value);
  if (meaningOf(open, emulation, value) !== "malloc") return address;
  const text = await emulation.tools.memory.readText(value, MAX_TEXT + 1n).then((bytes) => textIn(bytes), () => null); // it can be free, or have no end
  if (text === null || text.length < MIN_TEXT) return address;
  return `${address} ${JSON.stringify(text.slice(0, Number(MAX_TEXT)))}${text.length > MAX_TEXT ? "..." : ""}`;
}

/** The variables of the image that have another value than when it was loaded. */
async function findChanges(open: OpenImage, emulation: Emulation): Promise<Change[]> {
  const changes: Change[] = [];
  for (const { at: first, bytes: before } of emulation.writable) {
    const now = (await emulation.target.read(first, before.length))!;
    for (let i = 0; i < now.length;) {
      if (now[i] === before[i]) {
        i++;
        continue;
      }
      const variable = variableAt(open, emulation, first + BigInt(i));
      const start = variable ? Math.max(0, Number(variable.address - first)) : i - (i % 8);
      const end = variable ? start + variable.size : start + 8;
      const bytes = now.slice(start, end);
      const shape = variable?.shape;
      const name = variable?.name ?? addressText(open, emulation, first + BigInt(start));
      const value = shape?.kind === "number" ? numberText(shape, { bits: null }, bytes) : [1, 2, 4, 8].includes(bytes.length) ? addressText(open, emulation, integerOf(bytes)) : bytesText(bytes);
      changes.push({ what: name, value });
      i = end;
    }
  }
  return changes;
}

/** A variable of the image or of the thread, at an address of the emulated program. null: nobody knows which one. */
function variableAt(open: OpenImage, emulation: Emulation, at: bigint): { name: string | null; address: bigint; size: number; shape: Shape | null } | null {
  const inImage = emulation.toImage(at);
  if (inImage === null) {
    const found = threadVariableAt(open.image, at);
    return found && { ...found, shape: null };
  }
  const found = open.variables.at(inImage);
  return found && { name: found.name, address: emulation.toProgram(found.address), size: found.size, shape: shapeOf(open.debug.types, found.type) };
}

/** Text when it is text, and the first bytes when it is not. */
function bytesText(bytes: Uint8Array): string {
  const text = textIn(bytes);
  return text === null ? `${bytes.subarray(0, MAX_BYTES).toHex()}${bytes.length > MAX_BYTES ? "..." : ""}` : JSON.stringify(text);
}
