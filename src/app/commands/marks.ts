import { filterFunctions, type FunctionFilter, isMark, markAt, markFunction, MARKS } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import { AUTHOR } from "../cli/options.ts";
import type { CodeCommand } from "./command.ts";
import { describeEdit } from "./edits.ts";
import { findFunctionByText } from "./findFunction.ts";

export const markCommands: Record<string, CodeCommand> = {
  mark: {
    needs: "code",
    summary: "Marks a function as reviewed or suspicious, and says why. Without a mark, it takes the mark away",
    args: "<function> [mark] [why ...]",
    options: AUTHOR,
    run: (opened, [text, mark, ...why], author) => {
      const found = findFunctionByText(opened, text!);
      if ("problem" in found) return found;
      if (mark !== undefined && !isMark(mark)) return { problem: `${mark} is not a mark. It can be reviewed or suspicious` };
      const edit = markFunction(opened, found.address, mark ?? null, { by: author.by, reason: why.join(" ") || author.reason });
      return "problem" in edit ? edit : [describeEdit(edit)];
    },
  },
  marks: {
    needs: "code",
    summary: "The functions that are reviewed, suspicious or unmarked. Without one, all that have a mark",
    args: "[mark]",
    run: (opened, [filter]) => {
      if (filter !== undefined && filter !== "unmarked" && !isMark(filter)) return { problem: `${filter} is not a mark. It can be reviewed, suspicious or unmarked` };
      const wanted: readonly Exclude<FunctionFilter, "all">[] = filter ? [filter] : MARKS;
      const found = wanted.flatMap((one) => filterFunctions(opened, one));
      return found.map((address) => ({ address: hex(address), name: opened.names.ofFunction(address), ...(markAt(opened, address) ?? { mark: null, by: null, why: null }) }));
    },
  },
};
