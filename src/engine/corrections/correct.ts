import { type Address, hex } from "../../shared/index.ts";
import type { Author, Result } from "../edits/edit.ts";
import type { CodeFunction } from "../discovery/function.ts";
import { readTable } from "../discovery/jumpTable.ts";
import { readFunction } from "../listing/instructions.ts";
import type { OpenImage } from "../openImage.ts";
import { type CorrectionKind, type Targets, targetsText } from "./corrections.ts";

export const RETURNS = ["never", "always"] as const;
export type Returns = (typeof RETURNS)[number];
export const isReturns = (text: string): text is Returns => (RETURNS as readonly string[]).includes(text);

/** Says whether a function, an import or one call comes back. null takes it away. The next analysis uses it. */
export function correctReturns(open: OpenImage, at: Address, value: Returns | null, author: Author): Result {
  const address = placeOfReturns(open, at);
  // What the user takes away can be about a call that this analysis does not have.
  if (address === null && !isCorrected(open, "returns", at)) return { problem: `${hex(at)} is not the start of a function, an import or a call` };
  return open.edits.add({ ...author, kind: "returns", address: address ?? at, value });
}

/** An import can have many stubs and slots, and its first slot stands for all. */
function placeOfReturns(open: OpenImage, at: Address): Address | null {
  const { functions, code } = open;
  const start = functions.realStart(at);
  const imported = functions.importAt(start) ?? functions.importInSlot(start);
  if (imported) return imported.slots[0]!;
  if (functions.has(start)) return start;
  return codeAround(open, at)?.calls.some(({ from }) => from === at) && code.block(code.positionOf(at)!)[0]!.flow.kind === "call" ? at : null;
}

/** Says that a function starts at an address, or that none does. null takes it away. */
export function correctStart(open: OpenImage, at: Address, isStart: boolean | null, author: Author): Result {
  const { code, functions } = open;
  if (!isCorrected(open, "start", at)) {
    if (code.isData(at)) return { problem: `there is no code at ${hex(at)}` };
    if (functions.at(at)?.kind === "stub") return { problem: `${hex(at)} is a stub, which the linker made` };
    if (isStart && functions.has(at)) return { problem: `a function starts at ${hex(at)} already` };
    if (isStart === false && functions.partOf(at) !== at) return { problem: `no function starts at ${hex(at)}` };
  }
  return open.edits.add({ ...author, kind: "start", address: at, value: isStart === null ? null : isStart ? "yes" : "no" });
}

/** Says where a jump that the program computes can go. null takes it away. */
export function correctTargets(open: OpenImage, jump: Address, targets: Targets | null, author: Author): Result {
  const { code, memory } = open;
  if (targets) {
    const flow = codeAround(open, jump) && code.block(code.positionOf(jump)!)[0]!.flow;
    if (flow?.kind !== "jump" || flow.to !== null) return { problem: `${hex(jump)} is not a jump that the program computes, such as jmp rax` };
    const wrong = targets.kind === "addresses" ? targets.addresses.find((to) => code.isData(to)) : undefined;
    if (wrong !== undefined) return { problem: `there is no code at ${hex(wrong)}` };
    if (targets.kind === "table" && readTable(memory, code, targets.table, targets.entries) === null) return { problem: `${hex(targets.table)} is not a table with ${targets.entries} addresses of code, or distances from the table to code. You can write the targets one by one` };
  }
  return open.edits.add({ ...author, kind: "targets", address: jump, value: targets && targetsText(targets) });
}

/** Takes away what was said about a function, an import or a call, or says the opposite of what gander thinks. */
export function toggleReturns(open: OpenImage, at: Address, author: Author): Result {
  const { functions } = open;
  const place = placeOfReturns(open, at) ?? at;
  if (isCorrected(open, "returns", place)) return correctReturns(open, place, null, author);
  const imported = functions.importInSlot(place);
  const entry = codeAround(open, place);
  const call = entry?.address === place ? undefined : entry?.calls.find(({ from }) => from === place);
  const isEnd = imported ? functions.neverReturns({ kind: "import", import: imported }) : call ? functions.endsAt(entry!.address, call) : functions.neverReturns({ kind: "function", address: place });
  return correctReturns(open, place, isEnd ? "always" : "never", author);
}

/** The same for the start of a function. */
export const toggleStart = (open: OpenImage, at: Address, author: Author): Result => correctStart(open, at, isCorrected(open, "start", at) ? null : !open.functions.has(at), author);

/** Reads targets that somebody wrote: names and addresses, or a table such as `table:0x4a2000:60`. */
export function readTargetsText({ names, memory }: OpenImage, words: readonly string[]): Targets | { problem: string } {
  const addresses: Address[] = [];
  const [, table, entries] = /^table:(.+):([1-9]\d{0,4})$/.exec(words[0]!) ?? [];
  if (words[0]!.startsWith("table:") && (table === undefined || words.length > 1)) return { problem: "a table is one word with its address and how many entries it has, such as table:0x4a2000:60" };
  for (const word of table === undefined ? words : [table]) {
    const found = names.find(word).filter((at) => memory.mappingOf(at));
    if (found.length !== 1) return { problem: found.length === 0 ? `there is nothing at ${word}` : `${word} can be ${found.map(hex).join(", ")}` };
    addresses.push(found[0]!);
  }
  return table === undefined ? { kind: "addresses", addresses } : { kind: "table", table: addresses[0]!, entries: Number(entries) };
}

/** The instruction that has an address in its middle. null: the address is the start of one, or no function has it. */
export function instructionAround(open: OpenImage, at: Address): Address | null {
  const entry = codeAround(open, at);
  const found = entry && readFunction(open.code, entry).find((piece) => piece.kind === "instruction" && at > open.code.addressOf(piece.instruction.offset) && at < open.code.addressOf(piece.instruction.offset) + BigInt(piece.instruction.size));
  return found?.kind === "instruction" ? open.code.addressOf(found.instruction.offset) : null;
}

/** What the user takes away or changes can be about something that this analysis does not have. */
const isCorrected = ({ edits }: OpenImage, kind: CorrectionKind, at: Address) => edits.corrected.some((edit) => edit.kind === kind && edit.address === at);

/** The function that has the instruction at an address. */
function codeAround({ functions }: OpenImage, at: Address): CodeFunction | null {
  const start = functions.startOf(at);
  const entry = start === null ? null : functions.at(start);
  return entry?.kind === "code" ? entry : null;
}
