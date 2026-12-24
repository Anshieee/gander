import { expect, test } from "bun:test";
import { readFile } from "../../tools/corpus/check/summary.ts";
import { EXPECTED, readMade } from "../../tools/corpus/manifest.ts";

// `bun tools/corpus/main.ts check` also compares these files with LLVM, and has many more.
const expected = await Bun.file(EXPECTED).json();

test.each(readMade())("$name gives what expected.json says", async ({ name, path }) => {
  const reading = await readFile(await Bun.file(path).bytes());
  expect(reading).toHaveProperty("summary", expected[name].summary);
});
