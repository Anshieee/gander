import { createDataRow, describeUse, findUses, locate, type OpenImage, placeOfRow, placeText, referenceText, sizeOfData, ValueLines } from "../../engine/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import type { CodeCommand, Problem } from "./command.ts";

const WIDTH = 16;

export const dataCommands: Record<string, CodeCommand> = {
  uses: {
    needs: "code",
    summary: "The code that calls a function or uses data, and the pointers to it",
    args: "<address>",
    run: (opened, [text]) => {
      const at = findAddress(opened, text);
      if (typeof at === "object") return at;
      return findUses(opened, locate(opened, at)!).map((use) => {
        const described = describeUse(opened, use);
        return { from: hex(use.from), how: described.how, where: placeText(described), to: hex(use.to) };
      });
    },
  },
  value: {
    needs: "code",
    summary: "The value of a variable, with its type. What is left out inside { } is zero",
    args: "<address>",
    run: (opened, [text]) => {
      const at = findAddress(opened, text);
      if (typeof at === "object") return at;
      const variable = opened.variables.at(at);
      if (!variable) return { problem: `the file does not say which type ${text} has` };
      const lines = new ValueLines(opened, variable, [], Infinity);
      return lines.between(0, lines.total).map(({ address, text }) => ({ address: hex(address), value: text.map(({ text }) => text).join("") }));
    },
  },
  bytes: {
    needs: "code",
    summary: "The bytes at a name or address, in whole rows. Without a size, those of the thing that is there",
    args: "<address> [size]",
    run: (opened, [text, sizeText]) => {
      const at = findAddress(opened, text);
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
          inFile: row.inFile,
          section: row.section,
          names: row.names.map(({ at, name }) => `${hex(at)} ${name}`),
          pointers: row.pointers.map(({ at, reference }) => `${hex(at)} ${referenceText(reference)}`),
        };
      });
    },
  },
};

/** The address that text from the user means: a name or a number. */
function findAddress({ names, memory }: OpenImage, text: string | undefined): Address | Problem {
  if (text === undefined) return { problem: "say a name or an address" };
  const found = names.find(text).filter((at) => memory.mappingOf(at));
  if (found.length > 1) return { problem: `${text} can be ${found.map(hex).join(", ")}` };
  return found[0] ?? { problem: `there is nothing at ${text}` };
}
