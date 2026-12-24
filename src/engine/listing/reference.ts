import type { Instruction } from "../../decoder/index.ts";
import type { Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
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
  const target = findFunction(open.functions, at);
  if (target?.address === at) {
    return target.kind === "importStub" ? { kind: "import", import: target.import } : { kind: "function", address: at, name: open.names.ofFunction(at) };
  }
  const name = open.names.at(at);
  if (name !== null) return { kind: "symbol", address: at, name };
  const text = open.code.isData(at) ? readString(open, at) : null;
  return text === null ? { kind: "address", address: at } : { kind: "string", address: at, text };
}

/** The last function that starts at an address or before it. The address can be after its end. */
export function findFunction(functions: OpenImage["functions"], at: Address) {
  let low = 0;
  let high = functions.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (functions[middle]!.address <= at) low = middle + 1;
    else high = middle;
  }
  return functions[low - 1];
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
