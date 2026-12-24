import type { Instruction } from "../../decoder/index.ts";
import type { Import } from "../../loaders/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { Switch } from "../discovery/function.ts";
import type { OpenImage } from "../openImage.ts";

/** What an instruction points to. */
export type Reference =
  | { kind: "import"; import: Import }
  | { kind: "function"; address: Address; name: string }
  | { kind: "symbol"; address: Address; name: string }
  | { kind: "string"; address: Address; text: string }
  | { kind: "address"; address: Address }
  | { kind: "switch"; switch: Switch };

export function findReference({ flow, memory }: Instruction, open: OpenImage, slots: ReadonlyMap<Address, Import>): Reference | null {
  const at = "to" in flow && flow.to !== null ? flow.to : memory;
  if (at === null) return null;
  const imported = slots.get(at);
  if (imported) return { kind: "import", import: imported };
  const stub = open.functions.importAt(at);
  if (stub) return { kind: "import", import: stub };
  if (open.functions.has(at)) return { kind: "function", address: at, name: open.names.ofFunction(at) };
  const name = open.names.at(at);
  if (name !== null) return { kind: "symbol", address: at, name };
  const text = open.code.isData(at) ? readString(open, at) : null;
  return text === null ? { kind: "address", address: at } : { kind: "string", address: at, text };
}

export function referenceText(reference: Reference): string {
  switch (reference.kind) {
    case "import": return `import ${reference.import.name}`;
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

/** Text that a program can read: printable, long enough, and with a zero byte at the end. */
function readString({ memory }: OpenImage, at: Address): string | null {
  const data = memory.read(at, MAX_STRING);
  const end = data.indexOf(0);
  if (end < MIN_STRING) return null;
  const text = new TextDecoder().decode(data.subarray(0, end));
  return /(?![\t\r\n])[\p{Cc}\p{Co}\p{Cn}\ufffd]/u.test(text) ? null : text;
}
