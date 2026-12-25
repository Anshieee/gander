import type { Address } from "../../shared/index.ts";
import { readFunction } from "../listing/instructions.ts";
import type { OpenImage } from "../openImage.ts";
import type { Edit, Editor } from "./editFile.ts";

/** Who makes an edit, and why. */
export interface Author { by: Editor; reason: string | null }

export type Result = Edit | { problem: string };

const CONTROL = /\p{Cc}/u;

/** Gives a name to a function, to data or to an instruction. An empty one gives back the name of the file. A stub has no name of its own. */
export function rename(open: OpenImage, at: Address, name: string, author: Author): Result {
  const { functions, names, edits } = open;
  const address = functions.realStart(at);
  const imported = functions.importAt(address) ?? functions.importInSlot(address);
  if (imported) return { problem: `${imported.sourceName} is an import, and its name is the one that the library has` };
  if (CONTROL.test(name)) return { problem: "a name cannot have control characters" };
  if (/^(0x|sub_|.*\.cold_)[0-9a-f]+$/i.test(name)) return { problem: `${name} is how gander writes an address` };
  if (/^\d|\s/.test(name)) return { problem: `${JSON.stringify(name)} is not a name. It has no spaces, and it starts with a letter` };
  const other = names.find(name).find((named) => named !== address);
  if (other !== undefined) return { problem: `0x${other.toString(16)} already has the name ${name}` };
  return problemAt(open, address) ?? edits.add({ ...author, kind: "name", address, value: name || null });
}

/** Writes a comment next to an instruction or data. An empty one takes the comment away. */
export function comment(open: OpenImage, address: Address, text: string, author: Author): Result {
  if (CONTROL.test(text)) return { problem: "a comment is one line, without control characters" };
  return problemAt(open, address) ?? open.edits.add({ ...author, kind: "comment", address, value: text || null });
}

/** Something in the middle of an instruction would never be on the screen. */
function problemAt({ code, functions, memory }: OpenImage, address: Address): { problem: string } | null {
  if (!memory.mappingOf(address)) return { problem: `there is nothing at 0x${address.toString(16)}` };
  const start = functions.startOf(address);
  if (start === null) return null;
  for (const piece of readFunction(code, functions.at(start)!)) {
    if (piece.kind === "part") continue;
    const [at, size] = piece.kind === "gap" ? [piece.position, piece.size] : [piece.instruction.offset, piece.instruction.size];
    const first = code.addressOf(at);
    if (address >= first && address < first + BigInt(size)) return address === first ? null : { problem: `0x${address.toString(16)} is inside the instruction or data at 0x${first.toString(16)}` };
  }
  return null;
}
