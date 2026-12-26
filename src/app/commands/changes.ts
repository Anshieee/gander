import { compareVersions, type DiffLine, diffFunction, type FunctionDiff, matchVersions, type OpenImage, pairAlike, type VersionChange } from "../../engine/index.ts";
import { type Address, hex, signedHex } from "../../shared/index.ts";
import { instructionOf, instructionText, notesOf } from "./codeLine.ts";
import type { CodeCommand, Problem } from "./command.ts";
import { Item, type Report, type Row } from "../output.ts";
import { findFunctionByText } from "./findFunction.ts";
import { namedItem } from "./items.ts";

/** How many lines of code are printed without --limit. */
const USUAL_CODE = 400;
/** How many equal lines to show before and after those that changed. */
const AROUND = 3;

export const changesCommands: Record<string, CodeCommand> = {
  changes: {
    needs: "code",
    summary: "What is not the same in another version of the file: its functions, data and strings. With a function, how its code changed. What only moved is the same",
    args: "<new file> [function] [function of the new file]",
    run: async (opened, [path, text, textInNext], _author, { openOther }) => {
      const next = await openOther(path!);
      if ("problem" in next) return next;
      const matches = pairAlike(matchVersions(opened, next));
      if (text === undefined) return Object.assign(compareVersions(opened, next, matches).map((change) => describeChange(opened, next, change)), { ifEmpty: "The functions, the data and the strings are the same" });
      const from = findFunctionByText(opened, text);
      if ("problem" in from) return from;
      let to: Address | undefined = matches.functions.get(from.address)?.to;
      if (textInNext !== undefined) {
        const found = findFunctionByText(next, textInNext);
        if ("problem" in found) return { problem: `${path}: ${found.problem}` };
        to = found.address;
      }
      if (to === undefined) return { problem: `gander does not know which function of ${path} is ${text}. Without a function, this command shows which ones are new there. Give one of them after ${text}` };
      if (!matches.old.has(from.address) || !matches.next.has(to)) return { problem: `${text} only jumps to a library` };
      return describeDiff(opened, next, from.address, to, diffFunction(opened, next, matches, from.address, to));
    },
  },
};

function describeChange(old: OpenImage, next: OpenImage, change: VersionChange): Row {
  const { kind, from, to } = change;
  const item = (opened: OpenImage, at: Address | null) => {
    const name = at === null ? null : kind === "function" ? opened.names.ofFunction(at) : opened.names.at(at);
    return at === null ? null : new Item({ address: hex(at), name }, name === null ? hex(at) : `${hex(at)} ${name}`);
  };
  return { change: from === null ? "new" : to === null ? "gone" : "changed", kind, old: item(old, from), new: item(next, to), note: noteOf(change) };
}

function noteOf(change: VersionChange): string | null {
  if (change.kind === "string") return change.text;
  if (change.from === null || change.to === null) return null;
  if (change.kind === "function") return `${change.same} of ${change.count} instructions are the same${change.isSure ? "" : ". It is probably this function"}`;
  return `at +${hex(BigInt(change.offset))}: ${change.before.toHex()} -> ${change.after.toHex()}`;
}

function describeDiff(old: OpenImage, next: OpenImage, from: Address, to: Address, { lines, slots }: FunctionDiff): Report {
  const isNear = new Set(lines.flatMap((line, index) => (line.in === "both" ? [] : Array.from({ length: 2 * AROUND + 1 }, (_, i) => index - AROUND + i))));
  const shown: Item[] = [];
  let hidden = 0;
  const addHidden = () => {
    if (hidden > 0) shown.push(new Item({ change: "same", count: hidden }, `  (${hidden} equal)`));
    hidden = 0;
  };
  for (const [index, line] of lines.entries()) {
    if (!isNear.has(index)) {
      hidden++;
      continue;
    }
    addHidden();
    shown.push(lineItem(line.in === "old" ? old : next, line));
  }
  addHidden();
  const count = (wanted: DiffLine["in"]) => lines.filter((line) => line.in === wanted).length;
  return { length: shown.length, usual: USUAL_CODE, report: (start, end) => ({
    old: namedItem(from, old.names.ofFunction(from)),
    new: namedItem(to, next.names.ofFunction(to)),
    equal: count("both"), gone: count("old"), added: count("new"),
    movedStack: slots.map(({ from, to }) => new Item({ from: signedHex(from), to: signedHex(to) }, `${placeOnStack(from)} -> ${placeOnStack(to)}`)),
    code: shown.slice(start, end),
  }) };
}

const SIGNS = { old: ["gone", "-"], new: ["new", "+"], both: ["same", " "] } as const;

/** As `diff` writes them. An equal line has the address of the new file. */
function lineItem(opened: OpenImage, { in: where, row }: DiffLine): Item {
  const [change, sign] = SIGNS[where];
  return new Item({ change, address: hex(row.address), instruction: instructionOf(row), note: notesOf(row, opened) || null }, `${sign} ${hex(row.address)}  ${instructionText(row, opened)}`);
}

const placeOnStack = (distance: number) => (distance < 0 ? `var_${(-distance).toString(16)}` : `+${hex(BigInt(distance))}`);
