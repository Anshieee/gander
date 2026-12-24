import type { DebugType } from "../../loaders/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { decodeText, describeAddress, readString, type Reference, referenceText } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import { partsOf, type Shape, shapeOf, type Value } from "./shape.ts";

/** A piece of the text of a value. `to`: the address that it refers to. */
export interface ValueText { kind: "plain" | "label" | "number" | Reference["kind"]; text: string; to: Address | null }

/** Bigger values that are not text are arrays and records, so this is an unknown type or a damaged file. */
const MAX_SIZE = 16;
/** More than any text that a program has. */
const MAX_TEXT = 2 ** 24;

const number = (text: string): ValueText => ({ kind: "number", text, to: null });

/** The text of a value without parts. A string has no quotes yet. */
export function describeSimple(open: OpenImage, value: Value): ValueText {
  const { shape, at, size } = value;
  if (size === 0 || size > MAX_SIZE) return { kind: "plain", text: size === 0 ? "(not described)" : `(${size} bytes)`, to: null };
  if (shape?.kind === "pointer" || shape?.kind === "function") return describePointer(open, value);
  const bytes = open.memory.readLoaded(at, size);
  switch (shape?.kind) {
    case "enum": {
      const bits = value.bits?.count ?? size * 8;
      const found = readInteger(value, bytes);
      const name = shape.values.find((entry) => BigInt.asUintN(bits, entry.value) === found)?.name;
      return name ? { kind: "symbol", text: name, to: null } : number(integerText(found));
    }
    case "number": return number(numberText(shape, value, bytes));
    default: return number(integerText(readInteger(value, bytes)));
  }
}

/** The text in an array of characters. null: it is not an array of characters, or it has something else. */
export function readCharacters({ debug: { types }, memory }: OpenImage, { shape, at, size }: Value): string | null {
  if (shape?.kind !== "array" || shape.counts.length !== 1 || size > MAX_TEXT) return null;
  const element = shapeOf(types, shape.of);
  if (!isCharacter(element)) return null;
  if (memory.isZero(at, size)) return "";
  const bytes = memory.readLoaded(at, size);
  return decodeTexts(bytes.subarray(0, bytes.findLastIndex((byte) => byte !== 0) + 1));
}

/**
 * The text of a string in Go, Rust or Zig: a record with only a pointer to bytes and how many there are.
 * null: it is something else.
 */
export function readSizedText({ debug: { types }, memory, image }: OpenImage, value: Value): ValueText | null {
  const { shape } = value;
  if (shape?.kind !== "struct" || shape.members.length !== 2) return null;
  const parts = partsOf(types, value)!;
  if (parts.count !== 2) return null;
  const [start, length] = [parts.at(0), parts.at(1)];
  if (start.shape?.kind !== "pointer" || length.shape?.kind !== "number" || length.size !== 8 || start.size !== 8) return null;
  const of = shapeOf(types, start.shape.of);
  if (of?.kind !== "number" || of.size !== 1n || !(image.fixedAddress || memory.hasPointer(start.at))) return null;
  const to = address(readInteger(start, memory.readLoaded(start.at, 8)));
  const count = Number(readInteger(length, memory.readLoaded(length.at, 8)));
  const bytes = memory.read(to, Math.min(count, MAX_TEXT));
  const text = count > 0 && bytes.length === count ? decodeText(bytes) : null;
  return text === null ? null : { kind: "string", text, to };
}

const isCharacter = (shape: Shape) => shape?.kind === "number" && shape.format === "character" && shape.size === 1n;

function decodeTexts(bytes: Uint8Array): string | null {
  const text = new TextDecoder().decode(bytes);
  return text.split("\0").every((part) => part !== "" && decodeText(new TextEncoder().encode(part)) !== null) ? text : null;
}

function describePointer(open: OpenImage, { shape, at, size }: Value): ValueText {
  const { debug: { types }, functions, image, memory } = open;
  const imported = functions.importInSlot(at);
  if (imported) return { kind: "import", text: `import ${imported.name}`, to: null };
  const to = address(readInteger({ bits: null }, memory.readLoaded(at, size)));
  if (!memory.mappingOf(to) || !(image.fixedAddress || memory.hasPointer(at))) return number(integerText(to));
  const reference = describeAddress(open, to);
  // The type says that there is text, so one letter is enough.
  const text = reference.kind === "address" && shape?.kind === "pointer" && isCharacter(shapeOf(types, shape.of)) ? readString(open, to, 0) : null;
  if (text !== null) return { kind: "string", text, to };
  return { kind: reference.kind, text: reference.kind === "string" ? reference.text : referenceText(reference), to };
}

export function numberText({ format, size: ofType }: DebugType & { kind: "number" }, value: Pick<Value, "bits">, bytes: Uint8Array<ArrayBuffer>): string {
  const found = readInteger(value, bytes);
  const view = new DataView(bytes.buffer);
  if (format === "float" && ofType === 8n && bytes.length === 8) return String(view.getFloat64(0, true));
  if (format === "float" && ofType === 4n && bytes.length === 4) return shortFloat(view.getFloat32(0, true));
  if (format === "boolean" && found <= 1n) return found === 1n ? "true" : "false";
  if (format === "character" && found >= 0x20n && found < 0x7fn) return found === 0x27n ? "'\\''" : found === 0x5cn ? "'\\\\'" : `'${String.fromCharCode(Number(found))}'`;
  if (format === "signed") return String(BigInt.asIntN(value.bits?.count ?? bytes.length * 8, found));
  return integerText(found);
}

/** Without a sign. */
function readInteger({ bits }: Pick<Value, "bits">, bytes: Uint8Array): bigint {
  const all = bytes.reduceRight((sum, byte) => (sum << 8n) | BigInt(byte), 0n);
  return bits ? BigInt.asUintN(bits.count, all >> BigInt(bits.first)) : all;
}

/** Sizes and masks are easier to read in hexadecimal, and small numbers are the same in both. */
const integerText = (value: bigint) => (value < 10n ? String(value) : hex(value));

/** With only the digits that a float has: 0.1 and not 0.10000000149011612. */
function shortFloat(value: number): string {
  for (let digits = 6; digits < 9; digits++) {
    const short = Number(value.toPrecision(digits));
    if (Math.fround(short) === value) return String(short);
  }
  return String(value);
}
