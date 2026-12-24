import { createDataRow, placeOfRow, referenceText, sizeOfData } from "../../engine/index.ts";
import { address, hex } from "../../shared/index.ts";
import type { CodeCommand } from "./command.ts";

const WIDTH = 16;

export const dataCommands: Record<string, CodeCommand> = {
  bytes: {
    needs: "code",
    summary: "The bytes at a name or address, in whole rows. Without a size, those of the thing that is there",
    args: "<address> [size]",
    run: (opened, [text, sizeText]) => {
      if (text === undefined) return { problem: "say a name or an address" };
      const found = opened.names.find(text).filter((at) => opened.memory.mappingOf(at));
      if (found.length > 1) return { problem: `${text} can be ${found.map(hex).join(", ")}` };
      const [at] = found;
      if (at === undefined) return { problem: `there is nothing at ${text}` };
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
