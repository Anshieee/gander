import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import { analyzeImage } from "../openImage.ts";
import { readGraph } from "./graph.ts";

test("the code after a call that never returns does not follow it", async () => {
  // In `tell`, `call _exit` is at 0x12d9. The code after it runs only from the jump at 0x126e.
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/crash-asan")).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const { code, functions } = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
  const tell = functions.at(address(0x1259n));
  if (tell?.kind !== "code") throw new Error("tell has no code");
  const blocks = readGraph(code, functions, tell);
  const after = blocks.find(({ first }) => first === 0x12den)!;
  expect(after.before.map((i) => blocks[i]!.instructions.at(-1)!.address)).toEqual([address(0x126en)]);
});
