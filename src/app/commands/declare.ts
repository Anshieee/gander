import { declare, type Edit, undeclare } from "../../engine/index.ts";
import type { CodeCommand, Problem } from "./command.ts";
import { describeEdit } from "./edits.ts";
import { findAddress } from "./findAddress.ts";

export const declareCommands: Record<string, CodeCommand> = {
  declare: {
    needs: "code",
    summary: "Says in C what a type has inside, or what a function takes and returns",
    args: "[function] <text in C>",
    run: async (opened, args, author) => {
      const [text, name] = [args.at(-1), args.at(-2)];
      if (text === undefined || args.length > 2) return { problem: "write the declaration in C in one argument, such as 'struct conn { int fd; };'" };
      const at = name === undefined ? null : findAddress(opened, name);
      return at !== null && typeof at === "object" ? at : rowsOf(await declare(opened, text, at, author));
    },
  },
  undeclare: {
    needs: "code",
    summary: "Takes away the declaration of a function or of a type",
    args: "<function or type>",
    run: async (opened, words, author) => {
      const text = words.join(" ");
      if ([...opened.edits.types.keys()].some((name) => name.split(", ").includes(text))) return rowsOf(await undeclare(opened, text, author));
      const at = findAddress(opened, text || undefined);
      return typeof at === "object" ? at : rowsOf(await undeclare(opened, at, author));
    },
  },
};

const rowsOf = (edits: readonly Edit[] | Problem) => ("problem" in edits ? edits : edits.map(describeEdit));
