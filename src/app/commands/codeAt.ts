import { createListing, findRow, type ListingRow, type OpenImage, readCode } from "../../engine/index.ts";
import { type Address, hex, signedHex } from "../../shared/index.ts";
import type { Row, Rows } from "../output.ts";
import { instructionOf, notesOf, numberNotes } from "./codeLine.ts";
import type { CodeCommand } from "./command.ts";
import { describeLine } from "./describeLine.ts";
import { findAddress } from "./findAddress.ts";
import { relocationsNote } from "./relocations.ts";

/** How many instructions are printed without --limit. A function can have a hundred thousand. */
const USUAL = 40;

export const codeCommand: CodeCommand = {
  needs: "code",
  summary: "The instructions from any address to the end of its function, with their bytes, the size of the stack, notes and lines of the source. Also where gander found no function",
  args: "<address>",
  run: (opened, [text]) => {
    const at = findAddress(opened, text!);
    if (typeof at === "object") return at;
    const rows = rowsOfFunction(opened, at);
    const first = rows?.[0];
    if (first?.address === at) return { length: rows!.length, usual: USUAL, slice: (start, end) => rows!.slice(start, end).map((row, i, shown) => describeRow(row, opened, shown[i - 1])) };
    if (opened.memory.read(at, 1).length === 0) return { problem: `the file has no bytes at ${hex(at)}` };
    return codeWithoutFunction(opened, at, first ? `inside of ${first.kind === "instruction" ? "the instruction" : "the data"} at ${hex(first.address)}` : null);
  },
};

/** The listing of the function that has an address, from the row with it. null: no function has it. */
function rowsOfFunction(opened: OpenImage, at: Address): ListingRow[] | null {
  const start = opened.functions.startOf(at);
  if (start === null) return null;
  const found = opened.functions.at(start)!;
  const rows = createListing(opened, found);
  const row = findRow(rows, found.kind === "code" ? found.parts : [], at);
  // The name of a part comes before its first instruction, with the same address.
  return rows.slice(rows[row - 1]?.address === at ? row - 1 : row);
}

function describeRow(row: ListingRow, opened: OpenImage, before: ListingRow | undefined): Row {
  const isCode = row.kind === "instruction";
  return {
    address: hex(row.address),
    stack: isCode && row.depth !== null ? signedHex(row.depth) : null,
    bytes: isCode ? row.bytes.toHex() : null,
    instruction: instructionOf(row),
    note: notesOf(row, opened, before) || null,
    source: describeLine(isCode ? row.source : null),
  };
}

/** Reads the bytes as code, one instruction after the other. Nobody knows where it ends. `inside`: where the address really is, when it is not the start of an instruction. */
function codeWithoutFunction(opened: OpenImage, at: Address, inside: string | null): Rows {
  return {
    length: null, usual: USUAL,
    slice: (start, end) => readCode(opened, at, end).slice(start).map(({ address, bytes, text, reference, number }, i, shown) => ({
      address: hex(address), stack: null, bytes: bytes.toHex(), instruction: text ?? "(not code)",
      note: [...(address === at && inside ? [inside] : []), ...(text ? numberNotes(text, { reference, number }) : []), relocationsNote(opened, { address, bytes }, shown[i - 1] ?? null)].filter(Boolean).join("; ") || null, source: null,
    })),
  };
}
