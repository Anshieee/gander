import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import type { CodeFunction } from "../discovery/function.ts";
import { analyzeImage } from "../openImage.ts";
import { type Block, findBlocks } from "./blocks.ts";

const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/switches.so")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const { code, functions } = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
const catches = functions.at(address(0x1700n)) as CodeFunction;
const starts = (blocks: Block[]) => blocks.map(({ first }) => Number(first));

test("blocks end at jumps and returns, and calls do not end them", () => {
  // From the output of llvm-objdump. The last block is the catch. Its jump goes to 0x170b, after a call.
  expect(findBlocks(code, catches)).toEqual([
    { first: address(0x1700n), last: address(0x1706n), instructions: 5 },
    { first: address(0x170bn), last: address(0x1711n), instructions: 4 },
    { first: address(0x1712n), last: address(0x1726n), instructions: 7 },
  ]);
});

test("a block starts at another entry and at a case of a switch, even after a normal instruction", () => {
  expect(starts(findBlocks(code, { ...catches, otherEntries: [address(0x1704n)] }))).toEqual([0x1700, 0x1704, 0x170b, 0x1712]);
  const through = { from: address(0x1726n), table: address(0n), targets: [address(0x171cn)], first: 0n, otherwise: null, size: "checked" } as const;
  expect(starts(findBlocks(code, { ...catches, switches: [through] }))).toEqual([0x1700, 0x170b, 0x1712, 0x171c]);
});
