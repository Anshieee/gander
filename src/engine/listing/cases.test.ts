import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import type { CodeFunction } from "../discovery/function.ts";
import { analyzeImage } from "../openImage.ts";
import { casesText, findCases } from "./cases.ts";

const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/cases.so")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const { functions } = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
const textsIn = (start: bigint) => new Map([...findCases(functions.at(address(start)) as CodeFunction)].map(([at, cases]) => [Number(at), cases.map(casesText).join("; ")]));

test("each place of a switch has the values of the source", () => {
  // The numbers that each place gives to `work` in cases.c say which case it is.
  expect(textsIn(0x1450n)).toEqual(new Map([[0x148d, "default"], [0x148f, "case 10"], [0x149a, "case 11"], [0x1471, "case 12, 14..15"], [0x1480, "case 16"]]));
  expect(textsIn(0x14b0n)).toEqual(new Map([[0x1513, "default"], [0x14cc, "case -2"], [0x1504, "case -1"], [0x14e6, "case 0"], [0x14f5, "case 1"], [0x14d7, "case 2"]]));
});

test("the cases say which switch they are of when the function has two", () => {
  const texts = textsIn(0x1520n);
  expect([texts.get(0x1542), texts.get(0x1592), texts.get(0x15ae), texts.get(0x15f3)]).toEqual(["case 97 of 0x1540", "default of 0x1540", "case 1 of 0x15ac", "default of 0x15ac"]);
});

test("a place with many values shows the first ones, and targets from the user have no values", () => {
  const targets = Array.from({ length: 20 }, (_, i) => address(i % 2 ? 0x20n : 0x10n));
  const through = { from: address(1n), table: null, targets, first: 0n, otherwise: null, size: "checked" } as const;
  expect(casesText(findCases({ switches: [through] }).get(address(0x10n))![0]!)).toBe("case 0, 2, 4, 6, 8, 10, 12, 14 and 2 more");
  expect(findCases({ switches: [{ ...through, first: null, size: "told" }] }).size).toBe(0);
});
