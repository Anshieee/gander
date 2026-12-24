import { type CallTarget, createListing, describeIncoming, describeUse, findUses, type ListingRow, locate, markAt, type OpenImage, placeText, type Reference, referenceText, typeText } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import type { CodeCommand } from "./command.ts";
import { describeLine } from "./describeLine.ts";
import { findFunctionByText } from "./findFunction.ts";

const MAX_CODE = 400;
const MAX_ENTRIES = 40;
/** Where the notes start. A longer instruction moves only its own. */
const INSTRUCTION_WIDTH = 44;

export const functionCommand: CodeCommand = {
  needs: "code",
  summary: "All about one function: its code, what it calls, what uses it, its strings and its data",
  args: "<function>",
  run: (opened, [text]) => {
    const found = findFunctionByText(opened, text);
    if ("problem" in found) return found;
    const { address } = found;
    const mark = markAt(opened, address);
    const rows = createListing(opened, found);
    const references = rows.flatMap((row) => (row.kind === "instruction" && row.reference ? [row.reference] : []));
    const targets = found.kind === "code" ? found.calls.map(({ to }) => to) : [found.to];
    const leftOut: string[] = [];
    /** The same thing can be used many times, and it is there once. */
    const cut = (what: string, lines: readonly string[], max: number, command: string) => {
      const unique = [...new Set(lines)];
      if (unique.length > max) leftOut.push(`${unique.length - max} more of ${what}, in the command ${command}`);
      return unique.slice(0, max);
    };
    return [{
      address: hex(address),
      name: opened.names.ofFunction(address),
      signature: opened.signatures.textAt(address),
      fromOthers: describeIncoming(opened, address).map(({ place, text, isDisagreement }) => `${place}: ${text}${isDisagreement ? " (they disagree, so gander uses none)" : ""}`),
      returns: opened.functions.neverReturns({ kind: "function", address }) ? "never" : null,
      mark: mark && `${mark.mark}, by the ${mark.by}${mark.why ? `: ${mark.why}` : ""}`,
      source: describeLine(opened.debugFunctions.get(address)?.declared ?? null),
      usedBy: cut("usedBy", findUses(opened, locate(opened, address)!).map((use) => describeUse(opened, use)).map((use) => `${use.how} ${placeText(use)}`), MAX_ENTRIES, "uses"),
      calls: cut("calls", targets.map((to) => targetText(opened, to)), MAX_ENTRIES, "listing"),
      strings: cut("strings", references.flatMap((reference) => (reference.kind === "string" ? [`${hex(reference.address)} ${referenceText(reference)}`] : [])), MAX_ENTRIES, "listing"),
      data: cut("data", references.flatMap((reference) => (isData(opened, reference) ? [dataText(opened, reference)] : [])), MAX_ENTRIES, "listing"),
      code: cut("code", rows.map((row) => `${hex(row.address)}  ${instructionText(row, opened)}`), MAX_CODE, "listing"),
      leftOut,
    }];
  },
};

function targetText({ names, signatures }: OpenImage, to: CallTarget): string {
  switch (to.kind) {
    case "function": return `${hex(to.address)} ${signatures.textAt(to.address) ?? names.ofFunction(to.address)}`;
    case "insideFunction": return `${hex(to.address)} inside ${names.ofFunction(to.function)}`;
    case "import": return `import ${signatures.textOfImport(to.import) ?? to.import.sourceName}`;
    case "computed": return "(an address that the program computes)";
    case "outside": return `${hex(to.address)} (there is no code)`;
  }
}

type DataReference = Extract<Reference, { kind: "symbol" | "address" }>;

const isData = ({ functions, memory }: OpenImage, reference: Reference): reference is DataReference => (
  reference.kind === "symbol" || (reference.kind === "address" && functions.startOf(reference.address) === null && memory.mappingOf(reference.address) !== null)
);

function dataText({ variables, debug }: OpenImage, reference: DataReference): string {
  const { address } = reference;
  const name = reference.kind === "symbol" ? reference.name : "(no name)";
  const variable = variables.at(address);
  return `${hex(address)} ${name}${variable ? `: ${typeText(debug.types, variable.type)}` : ""}`;
}

/** Such as `mov edi, dword ptr [r14 + 4]    ; addrinfo->ai_family; domain`. */
export function instructionText(row: ListingRow, { names }: OpenImage): string {
  if (row.kind === "part") return `${row.name}:`;
  const [instruction, ...notes] = row.kind === "gap" ? [`(${row.size} bytes not reached)`] : [
    `${row.text.mnemonic} ${row.text.operands}`.trim(),
    // A jump has its address in the operands, and what is relative to `rip` does not.
    row.reference && !row.text.operands.includes(referenceText(row.reference)) && referenceText(row.reference),
    row.meaning?.operand && `${row.meaning.operand}${row.meaning.from === null ? "" : ` (from ${names.ofFunction(row.meaning.from)})`}`,
    row.meaning?.argument,
    row.neverReturns && "never returns",
  ];
  const comment = [...notes, row.comment && `comment: ${JSON.stringify(row.comment)}`].filter(Boolean).join("; ");
  return comment ? `${instruction!.padEnd(INSTRUCTION_WIDTH)}; ${comment}` : instruction!;
}
