import { codePlaceText, createListing, describeValues, findBlocks, readCode, search } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import { instructionOf, notesOf, numberNotes } from "./codeLine.ts";
import type { CodeCommand } from "./command.ts";
import { describeLine } from "./describeLine.ts";
import { findAddress } from "./findAddress.ts";
import { findFunctionByText } from "./findFunction.ts";
import { functionCommand } from "./function.ts";

export const codeCommands: Record<string, CodeCommand> = {
  functions: {
    needs: "code",
    summary: "The functions that gander found",
    run: ({ functions, names, debugFunctions, signatures }) => ({
      length: functions.count,
      slice: (start, end) => functions.addresses(start, end - start).map((address) => {
        const entry = functions.at(address)!;
        const debug = debugFunctions.get(entry.address);
        return {
          address: hex(entry.address),
          name: names.ofFunction(entry.address),
          kind: entry.kind,
          size: entry.kind === "code" ? entry.ranges.reduce((sum, { size }) => sum + size, 0) : entry.size,
          calls: entry.kind === "code" ? entry.calls.length : 0,
          switches: entry.kind === "code" ? entry.switches.length : 0,
          computedJumps: entry.kind === "code" ? entry.computedJumps.length : 0,
          source: debug ? describeLine(debug.declared) : null,
          signature: signatures.textAt(entry.address),
        };
      }),
    }),
  },
  function: functionCommand,
  classes: {
    needs: "code",
    summary: "The classes of C++ with virtual functions, also without symbols: what they come from, and their functions in order",
    run: ({ classes, names }) => classes.all.map(({ name, bases, table, typeInfo, virtual, imported }) => ({
      name, bases, table: table === null ? null : hex(table), typeInfo: hex(typeInfo),
      virtual: virtual.map((at, index) => (at === null ? imported[index] ?? "(none)" : `${hex(at)} ${names.ofFunction(at)}`)),
    })),
  },
  search: {
    needs: "code",
    summary: "The functions and data whose name has the letters of the text, best first",
    args: "<text ...>",
    run: (opened, words) => search(opened, words.join(" "), Infinity).hits.map(({ place, name }) => ({ address: hex(place.at), kind: place.kind === "code" ? "code" : "data", name })),
  },
  switches: {
    needs: "code",
    summary: "The jumps through tables, with the target of each case",
    run: (opened) =>
      [...opened.functions].flatMap((entry) => (entry.kind === "code" ? entry.switches : []).map(({ from, table, size, targets }) => ({
        address: hex(from),
        where: codePlaceText(opened, from),
        table: hex(table),
        size,
        cases: targets.length,
        targets: targets.map(hex),
      }))),
  },
  blocks: {
    needs: "code",
    summary: "The basic blocks of a function, with their first and last instruction",
    args: "<function>",
    run: (opened, args) => {
      const found = findFunctionByText(opened, args[0]!);
      if ("problem" in found) return found;
      return findBlocks(opened.code, found).map(({ first, last, instructions }) => ({ first: hex(first), last: hex(last), instructions }));
    },
  },
  frame: {
    needs: "code",
    summary: "The places of the stack that a function uses, and how many bytes there are until the next one",
    args: "<function>",
    run: (opened, args) => {
      const found = findFunctionByText(opened, args[0]!);
      if ("problem" in found) return found;
      if (found.kind !== "code") return { problem: `${args[0]} only jumps to another function` };
      const { frame } = describeValues(opened, found);
      if (!frame) return { problem: `${args[0]} has more than 100 KB of code, and gander does not follow the stack of such a large function` };
      return frame.map(({ offset, uses, ...place }) => ({ offset: signedHex(offset), ...place, uses: uses.length }));
    },
  },
  code: {
    needs: "code",
    summary: "The instructions from any address, also where gander found no function. Without a count, 20 of them",
    args: "<address> [count]",
    run: (opened, [text, countText = "20"]) => {
      const at = findAddress(opened, text!);
      if (typeof at === "object") return at;
      const count = Number(countText);
      if (!Number.isInteger(count) || count < 1) return { problem: `${countText} is not a number of instructions` };
      const rows = readCode(opened, at, count);
      if (rows.length === 0) return { problem: `the file has no bytes at ${hex(at)}` };
      return rows.map(({ address, bytes, text, reference }) => ({ address: hex(address), bytes: bytes.toHex(), instruction: text ?? "(not code)", note: text && (numberNotes(text, reference).join("; ") || null) }));
    },
  },
  listing: {
    needs: "code",
    summary: "The code of a function as a table, also with the bytes, the size of the stack and the line of the source of each instruction",
    args: "<function>",
    run: (opened, args) => {
      const found = findFunctionByText(opened, args[0]!);
      if ("problem" in found) return found;
      return createListing(opened, found).map((row) => ({
        address: hex(row.address),
        stack: row.kind === "instruction" && row.depth !== null ? signedHex(row.depth) : null,
        bytes: row.kind === "instruction" ? row.bytes.toHex() : null,
        instruction: instructionOf(row),
        note: notesOf(row, opened) || null,
        source: describeLine(row.kind === "instruction" ? row.source : null),
      }));
    },
  },
};

const signedHex = (value: number) => (value < 0 ? `-${hex(BigInt(-value))}` : hex(BigInt(value)));
