import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { startEmulator } from "../../emulator/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { Emulation } from "./emulation.ts";
import { describeEmulation } from "./report.ts";

const channel = startEmulator();
const isBuilt = !("problem" in channel);
if (isBuilt) channel.close();

test.skipIf(!isBuilt)("a function that chooses gives the result of the chosen one, and a call through the stub gets to it", async () => {
  // Built from relocations.c. `choose` gives back `one`, which gives back 1.
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/relocations-static")).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const open = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
  const { resolver } = loaded.image.choices[0]!;
  for (const start of [resolver, ...open.functions.stubsOf(resolver)]) {
    const emulation = await Emulation.start(open, start, []);
    if ("problem" in emulation) throw new Error(emulation.problem);
    await emulation.run(20);
    const { stopped, result, changes } = await describeEmulation(open, start, emulation);
    emulation.target.close();
    expect({ stopped, result, changes }).toEqual({ stopped: "it returned", result: "0x1", changes: [] });
  }
  expect(open.functions.stubsOf(resolver)).toHaveLength(1);
});
