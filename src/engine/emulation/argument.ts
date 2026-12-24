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

const MAX_ZEROS = 2 ** 30;

/** Separates arguments as the user types them: `5 "hello world" zeros:64`. Text in quotes is `text:`. */
export function splitArguments(text: string): string[] {
  return (text.match(/(?:[^\s"]|"[^"]*"?)+/g) ?? []).map((part) => `${part.startsWith('"') ? "text:" : ""}${part.replaceAll('"', "")}`);
}

/** Reads `42`, `-1`, `0x10`, `1.5`, `text:hello`, `bytes:00ff`, `zeros:64` or the name of something in the image. */
export function parseArgument(text: string, names: Names): Argument | { problem: string } {
  if (/^-?(\d+|0x[0-9a-f]+)$/i.test(text)) return { kind: "integer", value: text.startsWith("-") ? -BigInt(text.slice(1)) : BigInt(text) };
  if (/^-?\d+\.\d+(e[+-]?\d+)?$/i.test(text)) return { kind: "float", value: Number(text) };
  const [, how, rest] = /^(text|bytes|zeros):(.*)$/s.exec(text) ?? [];
  if (how === "text") return { kind: "memory", bytes: new TextEncoder().encode(`${rest}\0`) };
  if (how === "bytes" && /^([0-9a-f]{2})+$/i.test(rest!)) return { kind: "memory", bytes: Uint8Array.fromHex(rest!) };
  if (how === "zeros" && /^\d+$/.test(rest!) && Number(rest) > 0 && Number(rest) <= MAX_ZEROS) return { kind: "memory", bytes: new Uint8Array(Number(rest)) };
  const found = how === undefined ? names.find(text) : [];
  if (found.length === 1) return { kind: "address", at: found[0]! };
  return { problem: `${text} is not an argument. It can be 42, 1.5, text:hello, bytes:00ff, zeros:64 or a name in the file` };
}
