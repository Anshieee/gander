import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { findStrings } from "../search/strings.ts";
import { createListing } from "./listing.ts";
import { referenceText } from "./reference.ts";

/** Built from numbers.c. */
const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/numbers")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const open = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);

test("an instruction with a number of the data that never changes shows it", () => {
  const rows = [...open.functions].flatMap((entry) => createListing(open, entry)).flatMap((row) => (row.kind === "instruction" ? [row] : []));
  const numbers = rows.flatMap(({ text, reference }) => (reference?.kind === "number" ? [`${text.mnemonic} ${referenceText(reference)}`] : []));
  // Not the structure that `movups` copies, and not `limit`, which the program changes.
  expect(numbers).toEqual(["mulsd 0.1 at 0x1000438", "addsd 2147483647.0 at 0x1000440", "divss 0.3 at 0x1000448"]);
});

test("the codes for the colors of a terminal are part of a text, and other control letters are not", () => {
  expect(findStrings(open, "").map(({ text }) => text)).toEqual([" no text", "\x1b[31m%s\x1b[0m %f %f %ld\n"]);
});
