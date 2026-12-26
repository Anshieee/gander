import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { codePlaceText } from "./describeUse.ts";
import { findOffsets } from "./findOffsets.ts";

const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/offsets.so")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const open = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);

const usesOf = (offset: bigint) => findOffsets(open, offset).map(({ address, how, size }) => `${how} ${size} ${codePlaceText(open, address)}`);

test("an offset gives the code that writes, reads or computes that place, and not the one of the stack", () => {
  expect(usesOf(0x28n)).toEqual([
    "write 16 writes", "write 4 writes+0x4",
    "read 4 reads", "read 1 reads+0x3", "read 8 free_register",
    "address null others", "add null others+0x4",
  ]);
});

test("an offset can be before the register", () => {
  expect(usesOf(-0x28n)).toEqual(["read 8 before"]);
});
