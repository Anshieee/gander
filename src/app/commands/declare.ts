import { type Author, declare, type Edit, include, type OpenImage, setField, undeclare } from "../../engine/index.ts";
import { AUTHOR } from "../cli/options.ts";
import type { CodeCommand, Problem } from "./command.ts";
import { describeEdit } from "./edits.ts";
import { findAddress } from "./findAddress.ts";

export const declareCommands: Record<string, CodeCommand> = {
  declare: {
    needs: "code",
    options: ["remove", ...AUTHOR],
    summary: "Says in C what a type has inside, or what a function takes and returns. With --remove, takes away the one of a function, a type or a header",
    args: "[function] <text in C>",
    run: async (opened, args, author, { remove }) => {
      if (remove) return args.length > 1 ? { problem: "write only what to take away, such as 'struct conn'" } : takeAway(opened, args[0]!, author);
      const [text, name] = [args.at(-1), args.at(-2)];
      const at = name === undefined ? null : findAddress(opened, name);
      return at !== null && typeof at === "object" ? at : rowsOf(await declare(opened, text!, at, author));
    },
  },
  include: {
    needs: "code",
    options: ["headers", "define", ...AUTHOR],
    summary: "Uses the types and the functions of a header. -I says where it is, and -D gives it a macro",
    args: "<header>",
    run: async (opened, [header], author, { headers }) => rowsOf(await include(opened, header!, headers, author)),
  },
  field: {
    needs: "code",
    options: AUTHOR,
    summary: "Names a member of a declared struct by its offset, or adds one such as 'long used'",
    args: "<struct> <offset> <name or member>",
    run: async (opened, [record, offset, text], author) => {
      const at = Number(offset);
      if (!Number.isSafeInteger(at) || at < 0) return { problem: "write the struct, the offset and the member, such as conn 0x10 'long used'" };
      return rowsOf(await setField(opened, record!.replace(/^(?:struct|union) /, ""), at, text!, author));
    },
  },
};

async function takeAway(opened: OpenImage, text: string, author: Author) {
  const taken = await undeclare(opened, text, author);
  const at = "problem" in taken ? findAddress(opened, text) : null;
  return at === null || typeof at === "object" ? rowsOf(taken) : rowsOf(await undeclare(opened, at, author));
}

const rowsOf = (edits: readonly Edit[] | Problem) => ("problem" in edits ? edits : edits.map(describeEdit));
