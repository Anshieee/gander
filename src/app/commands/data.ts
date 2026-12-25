import { createDataRow, describeUse, FileValues, findStrings, findUses, locate, placeOfRow, placeText, referenceText, sizeOfData, usesOfString, ValueLines } from "../../engine/index.ts";
import { address, hex } from "../../shared/index.ts";
import type { CodeCommand } from "./command.ts";
import { findAddress } from "./findAddress.ts";

const WIDTH = 16;
/** Rows that a person can read. `uses` gives all of them. */
const MAX_USES = 8;

export const dataCommands: Record<string, CodeCommand> = {
  uses: {
    needs: "code",
    summary: "The code that calls a function or uses data, and the pointers to it",
    args: "<address>",
    run: (opened, [text]) => {
      const at = findAddress(opened, text!);
      if (typeof at === "object") return at;
      return findUses(opened, locate(opened, at)!).map((use) => {
        const described = describeUse(opened, use);
        return { from: hex(use.from), how: described.how, where: placeText(described), to: hex(use.to) };
      });
    },
  },
  strings: {
    needs: "code",
    summary: "The strings in the data, and what uses each one. With a text, only those that have it. Without one, short ones that nothing uses are left out",
    args: "[text ...]",
    run: (opened, words) => {
      const found = findStrings(opened, words.join(" "));
      // There can be a hundred thousand, and most times only some are printed.
      return { length: found.length, ifEmpty: "A text that the code writes or compares as numbers is only in the notes of function", slice: (start, end) => found.slice(start, end).map((string) => {
        const uses = [...new Set(usesOfString(opened, string).map((use) => describeUse(opened, use)).map((use) => `${use.how} ${placeText(use)}`))];
        return { address: hex(string.address), text: string.text, usedBy: uses.length > MAX_USES ? [...uses.slice(0, MAX_USES), `${uses.length - MAX_USES} more`] : uses };
      }) };
    },
  },
  value: {
    needs: "code",
    summary: "The value of a variable, with its type. What is left out inside { } is zero",
    args: "<address>",
    run: (opened, [text]) => {
      const at = findAddress(opened, text!);
      if (typeof at === "object") return at;
      const variable = opened.variables.at(at);
      if (!variable) return { problem: `the file does not say which type ${text} has` };
      const lines = new ValueLines(new FileValues(opened), variable, [], Infinity);
      return lines.between(0, lines.total).map(({ address, text, comments }) => ({ address: hex(address), value: text.map(({ text }) => text).join(""), comments: comments.map(({ at, comment }) => `${hex(at)} ${comment}`) }));
    },
  },
  bytes: {
    needs: "code",
    summary: "The bytes at a name or address, in whole rows. Without a size, those of the thing that is there",
    args: "<address> [size]",
    run: (opened, [text, sizeText]) => {
      const at = findAddress(opened, text!);
      if (typeof at === "object") return at;
      const size = sizeText === undefined ? sizeOfData(opened, at) : Number(sizeText);
      if (!Number.isInteger(size) || size < 1) return { problem: `${sizeText} is not a size` };

      const mapping = opened.memory.mappingOf(at)!;
      const { index: first } = placeOfRow(mapping, WIDTH, at);
      const { index: last } = placeOfRow(mapping, WIDTH, address(at + BigInt(size) - 1n));
      return Array.from({ length: last - first + 1 }, (_, i) => {
        const row = createDataRow(opened, mapping, WIDTH, first + i);
        return {
          address: hex(row.address),
          bytes: row.bytes.toHex(),
          text: Buffer.from(row.bytes).toString("latin1").replace(/[^ -~]/g, "."),
          inFile: row.inFile,
          section: row.section,
          names: row.names.map(({ at, name }) => `${hex(at)} ${name}`),
          pointers: row.pointers.map(({ at, reference }) => `${hex(at)} ${referenceText(reference)}`),
          comments: row.comments.map(({ at, comment }) => `${hex(at)} ${comment}`),
        };
      });
    },
  },
};

