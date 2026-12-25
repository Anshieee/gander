import { type CallTarget, createListing, describeIncoming, findUses, locate, markAt, type OpenImage, type Reference, referenceText, typeText } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { CodeCommand } from "./command.ts";
import { instructionOf, instructionText, notesOf } from "./codeLine.ts";
import { describeLine } from "./describeLine.ts";
import { Item, type Row } from "../output.ts";
import { findFunctionByText } from "./findFunction.ts";
import { uniqueItems, useItem } from "./items.ts";

const MAX_ENTRIES = 40;
/** How many lines of code are printed without --limit. */
const USUAL_CODE = 400;

export const functionCommand: CodeCommand = {
  needs: "code",
  summary: "All about one function: its code, what it calls, what uses it, its strings and its data",
  args: "<function>",
  run: (opened, [text]) => {
    const found = findFunctionByText(opened, text!);
    if ("problem" in found) return found;
    const { address } = found;
    const mark = markAt(opened, address);
    const rows = createListing(opened, found);
    const references = rows.flatMap((row) => (row.kind === "instruction" && row.reference ? [row.reference] : []));
    const targets = found.kind === "code" ? found.calls.map(({ to }) => to) : [found.to];
    const leftOut: string[] = [];
    const cut = (what: string, lines: readonly Item[], max: number, command: string) => {
      const unique = uniqueItems(lines);
      if (unique.length > max) leftOut.push(`${unique.length - max} more of ${what}, in the command ${command}`);
      return unique.slice(0, max);
    };
    const codeBetween = (start: number, end: number) => rows.slice(start, end).map((row) => new Item({ address: hex(row.address), instruction: instructionOf(row), note: notesOf(row, opened) || null }, `${hex(row.address)}  ${instructionText(row, opened)}`));
    const name = opened.names.ofFunction(address);
    // Who asks for the next lines has the rest already.
    return { length: rows.length, usual: USUAL_CODE, report: (start, end): Row => (start > 0 ? { address: hex(address), name, code: codeBetween(start, end) } : {
      address: hex(address),
      name,
      signature: opened.signatures.textAt(address),
      fromOthers: describeIncoming(opened, address).map(({ place, text, isDisagreement }) => `${place}: ${text}${isDisagreement ? " (they disagree, so gander uses none)" : ""}`),
      returns: opened.functions.neverReturns({ kind: "function", address }) ? "never" : null,
      mark: mark && `${mark.mark}, by the ${mark.by}${mark.why ? `: ${mark.why}` : ""}`,
      source: describeLine(opened.debugFunctions.get(address)?.declared ?? null),
      usedBy: cut("usedBy", findUses(opened, locate(opened, address)!).map((use) => useItem(opened, use)), MAX_ENTRIES, "uses"),
      calls: cut("calls", targets.map((to) => targetItem(opened, to)), MAX_ENTRIES, "code"),
      strings: cut("strings", references.flatMap((reference) => (reference.kind === "string" ? [new Item({ address: hex(reference.address), text: reference.text }, `${hex(reference.address)} ${referenceText(reference)}`)] : [])), MAX_ENTRIES, "code"),
      data: cut("data", references.flatMap((reference) => (isData(opened, reference) ? [dataItem(opened, reference)] : [])), MAX_ENTRIES, "code"),
      code: codeBetween(start, end),
      leftOut,
    }) };
  },
};

function targetItem({ names, signatures }: OpenImage, to: CallTarget): Item {
  const itemOf = (at: Address | null, name: string, signature: string | null, text: string) => new Item({ kind: to.kind, address: at === null ? null : hex(at), name, signature }, text);
  switch (to.kind) {
    case "function": {
      const [name, signature] = [names.ofFunction(to.address), signatures.textAt(to.address)];
      return itemOf(to.address, name, signature, `${hex(to.address)} ${signature ?? name}`);
    }
    case "insideFunction": return itemOf(to.address, names.ofFunction(to.function), null, `${hex(to.address)} inside ${names.ofFunction(to.function)}`);
    case "import": {
      const signature = signatures.textOfImport(to.import);
      return itemOf(null, to.import.sourceName, signature, `import ${signature ?? to.import.sourceName}`);
    }
    case "computed": return new Item({ kind: to.kind }, "(an address that the program computes)");
    case "outside": return new Item({ kind: to.kind, address: hex(to.address) }, `${hex(to.address)} (there is no code)`);
  }
}

type DataReference = Extract<Reference, { kind: "symbol" | "address" }>;

const isData = ({ functions, memory }: OpenImage, reference: Reference): reference is DataReference => (
  reference.kind === "symbol" || (reference.kind === "address" && functions.startOf(reference.address) === null && memory.mappingOf(reference.address) !== null)
);

function dataItem({ variables, debug }: OpenImage, reference: DataReference): Item {
  const { address } = reference;
  const name = reference.kind === "symbol" ? reference.name : null;
  const variable = variables.at(address);
  const type = variable ? typeText(debug.types, variable.type) : null;
  return new Item({ address: hex(address), name, type }, `${hex(address)} ${name ?? "(no name)"}${type ? `: ${type}` : ""}`);
}
