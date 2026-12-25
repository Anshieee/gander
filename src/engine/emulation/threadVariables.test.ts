import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { startEmulator } from "../../emulator/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { type Argument, parseArgument } from "./argument.ts";
import { Emulation } from "./emulation.ts";
import { describeEmulation } from "./report.ts";

const channel = startEmulator();
const isBuilt = !("problem" in channel);
if (isBuilt) channel.close();

// Both are built from thread.c. The library asks where its variables are, and the program knows it.
for (const file of ["thread", "thread.so"]) {
  test.skipIf(!isBuilt)(`the functions of ${file} find the variables of their thread`, async () => {
    const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf", file)).bytes();
    const loaded = loadImage(bytes);
    if (loaded.kind !== "loaded") throw new Error(loaded.reason);
    const open = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
    const emulate = async (name: string, ...texts: string[]) => {
      const start = open.names.find(name)[0]!;
      const emulation = await Emulation.start(open, start, texts.map((text) => parseArgument(text, open.names)).filter((argument): argument is Argument => !("problem" in argument)));
      if ("problem" in emulation) throw new Error(emulation.problem);
      await emulation.run(20);
      const { stopped, result, changes } = await describeEmulation(open, start, emulation);
      emulation.target.close();
      return { stopped, result, changes: changes.map(({ what, value }) => `${what} = ${value}`) };
    };
    expect(await emulate("next", "3")).toEqual({ stopped: "it returned", result: "8", changes: expect.arrayContaining([expect.stringMatching(/^count = (8|0x8)$/), expect.stringMatching(/^zero = (3|0x3)$/)]) });
    expect(await emulate("through")).toEqual({ stopped: "it returned", result: "8", changes: [] });
    expect((await emulate("aligned")).result).toBe("0");
    if (file === "thread.so") expect((await emulate("use_outside")).stopped).toBe("it uses the import outside");
  });
}
