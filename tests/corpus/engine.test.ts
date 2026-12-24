import { expect, test } from "bun:test";
import { join } from "node:path";
import { hide } from "../../tools/corpus/engine/hide.ts";
import { measure } from "../../tools/corpus/engine/measure.ts";
import { readMade } from "../../tools/corpus/manifest.ts";
import { loadImage } from "../../src/loaders/index.ts";

// `bun tools/corpus/main.ts engine` measures many more files.
const expected = await Bun.file(join(import.meta.dir, "../../tools/corpus/engine.json")).json();

test.each(readMade())("the analysis of $name gives what engine.json says", async ({ name, path }) => {
  expect(await measure(path)).toEqual(expected[name] ?? { kind: "skipped" });
});

test("a program without symbols has the names of a stripped one, and can also lose its unwind records", async () => {
  const bytes = await Bun.file(join(import.meta.dir, "../fixtures/elf/crash")).bytes();
  const read = (unwind: boolean) => {
    const loaded = loadImage(hide(bytes, unwind));
    if (loaded.kind !== "loaded") throw new Error(loaded.reason);
    return { tables: new Set(loaded.image.symbols.map(({ table }) => table)), hasUnwind: loaded.image.functionHints.some(({ origin }) => origin === "unwindTable") };
  };
  expect(read(false)).toEqual({ tables: new Set(["dynamic"]), hasUnwind: true });
  expect(read(true)).toEqual({ tables: new Set(["dynamic"]), hasUnwind: false });
});
