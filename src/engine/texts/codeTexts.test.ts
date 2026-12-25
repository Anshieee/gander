import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { findStrings } from "../search/strings.ts";
import { codeTextsNote } from "./codeTexts.ts";

// Built from texts.c.
const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/texts.so")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const open = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
const noteIn = (name: string) => {
  const start = open.names.find(name)[0]!;
  return codeTextsNote(open.codeTexts.all().filter(({ address }) => open.functions.startOf(address) === start));
};

test("letters that the code compares one after another are a text", () => {
  expect(noteIn("is_hyll")).toBe('compares "HYLL"');
  expect(noteIn("method")).toBe('compares "GET1" in any case');
  expect(noteIn("through_pointer")).toBe('compares "ptr"');
});

test("the numbers that have eight letters make one text, also when they share some", () => {
  expect(noteIn("is_database")).toBe('compares "SQLite format"');
  expect(noteIn("write_greeting")).toBe('writes "hello, world"');
});

test("letters of different things, one letter or another, and ranges are not a text", () => {
  expect([noteIn("apart"), noteIn("one_of"), noteIn("in_ranges")]).toEqual([null, null, null]);
});

test("strings finds them next to the ones in the data", () => {
  expect(findStrings(open, "sqlite")).toEqual([{ address: expect.any(BigInt), text: "SQLite format", code: "compare" }]);
});
