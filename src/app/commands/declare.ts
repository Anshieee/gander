import { declare, type Edit, include, setField, undeclare } from "../../engine/index.ts";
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
  include: {
    needs: "code",
    summary: "Uses the types and the functions of a header. -I says where it is, and -D gives it a macro",
    args: "<header>",
    run: async (opened, [header], author, { headers }) => (header === undefined ? { problem: "say which header, such as openssl/ssl.h or ./src/conn.h" } : rowsOf(await include(opened, header, headers, author))),
  },
  field: {
    needs: "code",
    summary: "Names a member of a declared struct by its offset, or adds one such as 'long used'",
    args: "<struct> <offset> <name or member>",
    run: async (opened, [record, offset, text], author) => {
      const at = Number(offset);
      if (record === undefined || text === undefined || !Number.isSafeInteger(at) || at < 0) return { problem: "write the struct, the offset and the member, such as conn 0x10 'long used'" };
      return rowsOf(await setField(opened, record.replace(/^(?:struct|union) /, ""), at, text, author));
    },
  },
  undeclare: {
    needs: "code",
    summary: "Takes away the declaration of a function, of a type or of a header",
    args: "<function, type or header>",
    run: async (opened, words, author) => {
      const text = words.join(" ");
      const taken = await undeclare(opened, text, author);
      const at = "problem" in taken ? findAddress(opened, text || undefined) : null;
      return at === null || typeof at === "object" ? rowsOf(taken) : rowsOf(await undeclare(opened, at, author));
    },
  },
};

const rowsOf = (edits: readonly Edit[] | Problem) => ("problem" in edits ? edits : edits.map(describeEdit));
