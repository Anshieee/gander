import { filterFunctions, type FunctionFilter, isMark, markAt, markFunction, MARKS } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import { AUTHOR } from "../cli/options.ts";
import type { CodeCommand } from "./command.ts";
import { describeEdit } from "./edits.ts";
import { findFunctionByText } from "./findFunction.ts";

export const markCommands: Record<string, CodeCommand> = {
  mark: {
    needs: "code",
    summary: "Marks a function as reviewed or suspicious. --reason says why",
    args: "<function> [mark]",
    options: ["remove", ...AUTHOR],
    run: (opened, [text, mark], author, { remove }) => {
      const found = findFunctionByText(opened, text!);
      if ("problem" in found) return found;
      if (remove !== (mark === undefined)) return { problem: "write the mark, or --remove to take it away, and not both" };
      if (mark !== undefined && !isMark(mark)) return { problem: `${mark} is not a mark. It can be reviewed or suspicious` };
      const edit = markFunction(opened, found.address, mark ?? null, author);
      return "problem" in edit ? edit : [describeEdit(edit)];
    },
  },
  marks: {
    needs: "code", inProject: "eachFile",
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
