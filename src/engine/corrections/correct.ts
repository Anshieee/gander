import { type Address, hex } from "../../shared/index.ts";
import type { Author, Result } from "../edits/edit.ts";
import type { OpenImage } from "../openImage.ts";

export const RETURNS = ["never", "always"] as const;
export type Returns = (typeof RETURNS)[number];
export const isReturns = (text: string): text is Returns => (RETURNS as readonly string[]).includes(text);

/** Says whether a function, an import or one call comes back. null takes it away. The next analysis uses it. */
export function correctReturns(open: OpenImage, at: Address, value: Returns | null, author: Author): Result {
  const address = placeOfReturns(open, at);
  // What the user takes away can be about a call that this analysis does not have.
  if (address === null && !open.edits.returns.has(at)) return { problem: `${hex(at)} is not the start of a function, an import or a call` };
  return open.edits.add({ ...author, kind: "returns", address: address ?? at, value });
}

/** An import can have many stubs and slots, and its first slot stands for all. */
function placeOfReturns({ functions, code }: OpenImage, at: Address): Address | null {
  const start = functions.realStart(at);
  const imported = functions.importAt(start) ?? functions.importInSlot(start);
  if (imported) return imported.slots[0]!;
  if (functions.has(start)) return start;
  const owner = functions.startOf(at);
  const entry = owner === null ? null : functions.at(owner);
  return entry?.kind === "code" && entry.calls.some(({ from }) => from === at) && code.block(code.positionOf(at)!)[0]!.flow.kind === "call" ? at : null;
}
