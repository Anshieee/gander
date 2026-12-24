import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { Author, Result } from "./edit.ts";
import type { Editor } from "./editFile.ts";

/** What the user or an agent says about a function that they read. */
export const MARKS = ["reviewed", "suspicious"] as const;
export type Mark = (typeof MARKS)[number];
export const isMark = (text: string): text is Mark => (MARKS as readonly string[]).includes(text);

export interface FunctionMark { mark: Mark; by: Editor; why: string | null }

/** Marks the function that has the code at an address. The reason of the author says why. null takes the mark away. */
export function markFunction(open: OpenImage, at: Address, mark: Mark | null, author: Author): Result {
  const address = open.functions.startOf(open.functions.realStart(at));
  if (address === null) return { problem: `there is no function at 0x${at.toString(16)}` };
  const imported = open.functions.importAt(address);
  if (imported) return { problem: `${imported.sourceName} is an import, and its code is in another file` };
  return open.edits.add({ ...author, kind: "mark", address: placeOfMark(open, address), value: mark });
}

/** An older gander, or a moment before the analysis ended, can have marked a part of the function. */
function placeOfMark({ functions, edits: { marks } }: OpenImage, start: Address): Address {
  return marks.has(start) ? start : functions.partsOf(start).find((part) => marks.has(part)) ?? start;
}

/** The mark of the function that starts at an address. */
export function markAt(open: OpenImage, start: Address): FunctionMark | null {
  const edit = open.edits.marks.get(placeOfMark(open, start));
  return edit ? { mark: edit.value as Mark, by: edit.by, why: edit.reason } : null; // `markFunction` writes them all
}

export type FunctionFilter = "all" | "unmarked" | Mark;

/** The functions that a filter leaves, in order of address. A stub has no code to read, so it is not one without a mark. */
export function filterFunctions(open: OpenImage, filter: Exclude<FunctionFilter, "all">): Address[] {
  const { functions, edits } = open;
  if (filter === "unmarked") return functions.addresses(0, functions.count).filter((address) => markAt(open, address) === null && functions.at(address)!.kind === "code");
  const marked = new Set([...edits.marks.keys()].flatMap((at) => functions.at(at)?.address ?? []));
  return [...marked].filter((address) => markAt(open, address)?.mark === filter).sort((a, b) => (a < b ? -1 : 1));
}
