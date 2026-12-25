import { codePlaceText, compareAnalyses, correctReturns, type Edit, isReturns, type OpenImage } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import { AUTHOR } from "../cli/options.ts";
import type { Report } from "../output.ts";
import type { CodeCommand, Problem } from "./command.ts";
import { findAddress } from "./findAddress.ts";
import { namedItem } from "./items.ts";

export const correctionCommands: Record<string, CodeCommand> = {
  returns: {
    needs: "code",
    summary: "Says that a function, an import or one call never comes back, or always does. The code after such a call does not run",
    args: "<place> [never|always]",
    options: ["remove", ...AUTHOR],
    run: (opened, [place, value], author, { remove, analyzeAgain }) => {
      if (remove !== (value === undefined)) return { problem: "write never or always, or --remove to take it away, and not both" };
      if (value !== undefined && !isReturns(value)) return { problem: `${value} is not an answer. It can be never or always` };
      const at = findAddress(opened, place!);
      if (typeof at === "object") return at;
      return withChanges(opened, correctReturns(opened, at, value ?? null, author), analyzeAgain);
    },
  },
  corrections: {
    needs: "code", inProject: "eachFile",
    summary: "What the user and agents corrected in the analysis",
    run: (opened) => [...opened.edits.returns.values()].sort((a, b) => (a.address < b.address ? -1 : 1))
      .map(({ address, value, by, reason }) => ({ address: hex(address), where: placeOf(opened, address), kind: "returns", value, by, reason })),
  },
};

/** An import has the place of its slot, and its name says more. */
const placeOf = (opened: OpenImage, at: Address) => opened.functions.importInSlot(at)?.sourceName ?? codePlaceText(opened, at);

/** A correction with what the analysis finds now, because it can also take away something that was right. */
async function withChanges(before: OpenImage, edit: Edit | Problem, analyzeAgain: () => Promise<OpenImage>): Promise<Report | Problem> {
  if ("problem" in edit) return edit;
  const after = await analyzeAgain();
  const { changed, added, gone } = compareAnalyses(before, after);
  const named = (opened: OpenImage, addresses: readonly Address[]) => addresses.map((address) => namedItem(address, opened.names.ofFunction(address)));
  const address = "address" in edit ? edit.address : null;
  return {
    length: 0, short: ["changed", "new", "gone"],
    report: () => ({ address: address && hex(address), where: address && placeOf(after, address), value: edit.value, by: edit.by, reason: edit.reason, changed: named(after, changed), new: named(after, added), gone: named(before, gone) }),
  };
}
