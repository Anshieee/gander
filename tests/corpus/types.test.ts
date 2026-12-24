import { expect, test } from "bun:test";
import { join } from "node:path";
import { measureTypes } from "../../tools/corpus/types/measure.ts";

test("the types that gander deduces are the ones of the debug information", async () => {
  // `bun tools/corpus/main.ts types` measures many more files.
  expect(await measureTypes(join(import.meta.dir, "../fixtures/elf/emulate.so"))).toEqual({
    pointers: 32, withoutLocals: { typed: 17, firstPart: 0, wrong: 0 }, withoutDebug: { typed: 0, firstPart: 0, wrong: 0 }, problems: [],
  });
});
