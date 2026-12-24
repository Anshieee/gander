import { expect, test } from "bun:test";
import { join } from "node:path";
import { measureSwitches } from "../../tools/corpus/switches/measure.ts";

// `bun tools/corpus/main.ts switches` measures real programs. These are odd.c with a few compilers, made by build.sh.
const folder = join(import.meta.dir, "../fixtures/switches");
const programs = [...new Bun.Glob("*.tables").scanSync(folder)].map((name) => name.slice(0, -".tables".length)).sort();

test.each(programs)("the switches of %s are the ones that the compiler wrote", async (name) => {
  const { real, exact, problems, others } = await measureSwitches(join(folder, name));
  expect(problems).toEqual([]);
  expect({ hasSwitches: real > 5, exact, others }).toEqual({ hasSwitches: true, exact: real, others: 1 }); // the labels of `interpreter`
});
