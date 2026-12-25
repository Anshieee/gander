import type { Import } from "../../loaders/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { TABLE_HEADER } from "../classes/readClasses.ts";
import type { Switch } from "../discovery/function.ts";
import type { OpenImage } from "../openImage.ts";

/** What an instruction or a pointer in the data points to. */
export type Reference =
  | { kind: "import"; import: Import }
  | { kind: "function"; address: Address; name: string }
  | { kind: "symbol"; address: Address; name: string }
  | { kind: "string"; address: Address; text: string }
  | { kind: "address"; address: Address }
  | { kind: "switch"; switch: Switch };

export function describeAddress(open: OpenImage, to: Address): Reference {
  const at = open.functions.functionInSlot(to) ?? open.functions.realStart(to);
  const imported = open.functions.importInSlot(at) ?? open.functions.importAt(at);
  if (imported) return { kind: "import", import: imported };
  if (open.functions.partOf(at) === at) return { kind: "function", address: at, name: open.names.ofFunction(at) };
  // Objects point to the first function of the table of their class.
  const table = open.names.at(address(at - TABLE_HEADER));
  const name = open.names.at(at) ?? (table?.startsWith("vtable for ") ? table : null);
  if (name !== null) return { kind: "symbol", address: at, name };
  const text = open.code.isData(at) ? readString(open, at) : null;
  return text === null ? { kind: "address", address: at } : { kind: "string", address: at, text };
}

export function referenceText(reference: Reference): string {
  switch (reference.kind) {
    case "import": return `import ${reference.import.sourceName}`;
    case "function": return reference.name;
    case "symbol": return reference.name;
    case "string": return JSON.stringify(reference.text);
    case "address": return hex(reference.address);
    case "switch": return `switch with ${reference.switch.targets.length} cases${reference.switch.size === "inferred" ? " (inferred)" : ""}`;
  }
}

/** Short enough for formats such as "%d" and "rb". */
const MIN_STRING = 2;
const MAX_STRING = 4096;

/** Text that a program can read: printable, long enough, and with a zero byte at the end. The bytes of an address are not text. */
export function readString({ memory }: OpenImage, at: Address, minimum = MIN_STRING): string | null {
  const data = memory.read(at, MAX_STRING);
  const end = data.indexOf(0);
  if (end < minimum || memory.isWritten(at, end + 1)) return null;
  return decodeText(data.subarray(0, end));
}

/** null: the bytes are not text that people read. */
export function decodeText(bytes: Uint8Array): string | null {
  const text = new TextDecoder().decode(bytes);
  return /(?![\t\r\n])[\p{Cc}\p{Co}\p{Cn}\ufffd]/u.test(text) ? null : text;
}
