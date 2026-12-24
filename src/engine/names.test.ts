import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../decoder/index.ts";
import { loadImage, readDebugInfo } from "../loaders/index.ts";
import { address } from "../shared/index.ts";
import { analyzeImage } from "./openImage.ts";

test("a function shows its name in the source, and its symbol still finds it", async () => {
  const bytes = await Bun.file(join(import.meta.dir, "../../tests/fixtures/elf/shapes.so")).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const { names } = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
  const area = address(0x1360n);
  expect(names.ofFunction(area)).toBe("shapes::Square::area");
  expect(names.find("shapes::Square::area")).toEqual([area]);
  expect(names.find("_ZNK6shapes6Square4areaEv")).toEqual([area]);
});
