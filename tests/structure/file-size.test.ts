import { expect, test } from "bun:test";
import { readSourceFiles } from "./sourceFiles.ts";

const MAX_LINES = 300;

test(`no source file has more than ${MAX_LINES} lines`, async () => {
  const files = [...(await readSourceFiles("src/**/*.{ts,tsx}")), ...(await readSourceFiles("tests/**/*.{ts,tsx}"))];
  const long = files
    .map(({ path, text }) => ({ path, lines: text.trimEnd().split("\n").length }))
    .filter(({ lines }) => lines > MAX_LINES);
  expect(long).toEqual([]);
});
