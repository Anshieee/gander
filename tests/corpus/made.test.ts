import { expect, test } from "bun:test";
import { basename, dirname, join } from "node:path";
import { readFile } from "../../tools/corpus/check/summary.ts";
import { EXPECTED, readMade } from "../../tools/corpus/manifest.ts";

// `bun tools/corpus/main.ts check` also compares these files with LLVM, and has many more.
const expected = await Bun.file(EXPECTED).json();

test.each(readMade())("$name gives what expected.json says", async ({ name, path, needs = [] }) => {
  const reading = await readFile(await Bun.file(path).bytes(), await Promise.all(needs.map((other) => Bun.file(join(dirname(path), basename(other))).bytes())));
  if ("reason" in reading) expect(reading).toEqual(expected[name]);
  else expect(reading.summary).toEqual(expected[name].summary);
});
