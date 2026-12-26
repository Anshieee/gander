import { readFileSync } from "node:fs";
import type { Address } from "../../shared/index.ts";
import type { Names } from "../names.ts";

/** What the user gives to an emulated function. */
export type Argument =
  | { kind: "integer"; value: bigint }
  | { kind: "float"; value: number }
  /** The function gets the address of these bytes. */
  | { kind: "memory"; bytes: Uint8Array }
  /** The function gets the address of something in the image. */
  | { kind: "address"; at: Address };

/** What the user gives to a function that a fuzzer runs. */
export type FuzzArgument =
  | Argument
  /** The function gets the address of the bytes that change. `isText`: a zero goes after them. */
  | { kind: "input"; isText: boolean }
  /** How many of these bytes there are. */
  | { kind: "size" };

const MAX_ZEROS = 2 ** 30;

/** Separates arguments as the user types them: `5 "hello world" zeros:64`. Text in quotes is `text:`. */
export function splitArguments(text: string): string[] {
  return (text.match(/(?:[^\s"]|"[^"]*"?)+/g) ?? []).map((part) => `${part.startsWith('"') ? "text:" : ""}${part.replaceAll('"', "")}`);
}

/** Reads `42`, `-1`, `0x10`, `1.5`, `text:hello`, `bytes:00ff`, `zeros:64`, `file:in.bin`, `textfile:in.txt` or the name of something in the image. */
export function parseArgument(text: string, names: Names): Argument | { problem: string } {
  if (/^-?(\d+|0x[0-9a-f]+)$/i.test(text)) return { kind: "integer", value: text.startsWith("-") ? -BigInt(text.slice(1)) : BigInt(text) };
  if (/^-?\d+\.\d+(e[+-]?\d+)?$/i.test(text)) return { kind: "float", value: Number(text) };
  const [, how, rest] = /^(text|bytes|zeros|file|textfile):(.*)$/s.exec(text) ?? [];
  if (how === "text") return { kind: "memory", bytes: new TextEncoder().encode(`${rest}\0`) };
  if (how === "bytes" && /^([0-9a-f]{2})+$/i.test(rest!)) return { kind: "memory", bytes: Uint8Array.fromHex(rest!) };
  if (how === "zeros" && /^\d+$/.test(rest!) && Number(rest) > 0 && Number(rest) <= MAX_ZEROS) return { kind: "memory", bytes: new Uint8Array(Number(rest)) };
  if (how === "file" || how === "textfile") return readArgument(rest!, how === "textfile");
  const found = how === undefined ? names.find(text) : [];
  if (found.length === 1) return { kind: "address", at: found[0]! };
  return { problem: `${text} is not an argument. It can be 42, 1.5, text:hello, bytes:00ff, zeros:64, file:in.bin or a name in the file` };
}

/** `isText`: a zero goes after the bytes, as in a string of C. */
function readArgument(path: string, isText: boolean): Argument | { problem: string } {
  try {
    const bytes = readFileSync(path);
    return { kind: "memory", bytes: isText ? withZero(bytes) : Uint8Array.from(bytes) };
  } catch {
    return { problem: `gander cannot read the file ${path}` };
  }
}

/** Reads also `input`, `text` and `size`: the bytes that a fuzzer changes, the same with a zero after them, and how many there are. */
export function parseFuzzArgument(text: string, names: Names): FuzzArgument | { problem: string } {
  if (text === "input" || text === "text") return { kind: "input", isText: text === "text" };
  return text === "size" ? { kind: "size" } : parseArgument(text, names);
}

/** As a string of C. */
export function withZero(bytes: Uint8Array): Uint8Array {
  const text = new Uint8Array(bytes.length + 1);
  text.set(bytes);
  return text;
}
