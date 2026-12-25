import { join } from "node:path";
import { loadElf } from "../elf/index.ts";
import { readDebugInfo } from "./index.ts";

/**
 * Reads the debug information of shapes.so with damage in 1000 ways, and prints how many had a problem. It is a program of
 * its own because each time needs the memory of a new WebAssembly module, and Bun frees the old ones slowly in a process that also has what
 * all the other tests use.
 */
const shapes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/shapes.so")).bytes();
let seed = 1;
const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
const load = (bytes: Uint8Array) => {
  const loaded = loadElf(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return loaded.image;
};
const debug = load(shapes).debugSections;
let withProblems = 0;
for (let run = 0; run < 1000; run++) {
  const bytes = shapes.slice();
  for (let i = 0; i < 4; i++) {
    const { offset, size } = debug[random(debug.length)]!;
    bytes[Number(offset) + random(Number(size))] = random(256);
  }
  if ((await readDebugInfo(load(bytes), bytes)).diagnostics.length > 0) withProblems++;
}
console.log(withProblems);
