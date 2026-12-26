import { describeData, FileValues, findStrings, findUses, locate, referenceText, sizeOfData, usesOfString, ValueLines } from "../../engine/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import type { CodeCommand } from "./command.ts";
import { Item } from "../output.ts";
import { findAddress } from "./findAddress.ts";
import { codeUseItem, namedItem, uniqueItems, useItem, useRow } from "./items.ts";
import { relocationItem } from "./relocations.ts";

const commentItem = ({ at, comment }: { at: Address; comment: string }) => new Item({ address: hex(at), comment }, `${hex(at)} ${comment}`);

const WIDTH = 16;

export const dataCommands: Record<string, CodeCommand> = {
  uses: {
    needs: "code", inProject: "uses",
    summary: "The code that calls a function or uses data, and the pointers to it",
    args: "<address>",
    run: (opened, [text]) => {
      const at = findAddress(opened, text!);
      if (typeof at === "object") return at;
      return findUses(opened, locate(opened, at)!).map((use) => useRow(opened, use));
    },
  },
  strings: {
    needs: "code", inProject: "eachFile",
    summary: "The strings in the data, and what uses each one. Also the texts that the code compares or writes as numbers, with the address of the code. With a text, only those that have it. Without one, short ones that nothing uses are left out",
    args: "[text]",
    run: (opened, [text = ""]) => {
      const found = findStrings(opened, text);
      // There can be a hundred thousand, and most times only some are printed.
      return { length: found.length, ifEmpty: "A text that the program makes when it runs, such as one that it decrypts, is not in the file", slice: (start, end) => found.slice(start, end).map((string) => {
        const uses = string.code === null ? uniqueItems(usesOfString(opened, string).map((use) => useItem(opened, use))) : [codeUseItem(opened, string.address, string.code)];
        return { address: hex(string.address), text: string.text, usedBy: uses };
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
      return lines.between(0, lines.total).map(({ address, text, comments }) => ({ address: hex(address), value: text.map(({ text }) => text).join(""), comments: comments.map(commentItem) }));
    },
  },
  bytes: {
    needs: "code",
    summary: "The bytes from a name or address, as the program has them when it starts. fileBytes is what the file has, when it is something else. Without a size, those of the thing that is there",
    args: "<address> [size]",
    run: (opened, [text, sizeText]) => {
      const at = findAddress(opened, text!);
      if (typeof at === "object") return at;
      const size = sizeText === undefined ? sizeOfData(opened, at) : Number(sizeText);
      if (!Number.isInteger(size) || size < 1) return { problem: `${sizeText} is not a size` };

      const mapping = opened.memory.mappingOf(at)!;
      const length = Math.min(size, Number(mapping.address + mapping.size - at));
      return Array.from({ length: Math.ceil(length / WIDTH) }, (_, i) => {
        const row = describeData(opened, address(at + BigInt(i * WIDTH)), Math.min(WIDTH, length - i * WIDTH));
        return {
          address: hex(row.address),
          bytes: row.bytes.toHex(),
          text: Buffer.from(row.bytes).toString("latin1").replace(/[^ -~]/g, "."),
          inFile: row.inFile,
          fileBytes: row.fileBytes && row.fileBytes.toHex(),
          relocations: row.relocations.map(relocationItem),
          section: row.section,
          names: row.names.map(({ at, name }) => namedItem(at, name)),
          pointers: row.pointers.map(({ at, reference }) => new Item({ address: hex(at), to: referenceText(reference) }, `${hex(at)} ${referenceText(reference)}`)),
          comments: row.comments.map(commentItem),
        };
      });
    },
  },
};

