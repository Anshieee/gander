import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import { analyzeImage } from "../openImage.ts";

test("the switches and the catch block of a C++ file are part of its functions", async () => {
  // Built from switches.cpp. The expected values come from llvm-objdump.
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/switches.so")).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const functions = [...analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes).functions].filter((entry) => entry.kind === "code");
  expect(functions.map(({ ranges }) => ranges)).toEqual([
    [{ address: address(0x1620n), size: 105 }],
    [{ address: address(0x1690n), size: 105 }],
    [{ address: address(0x1700n), size: 40 }],
    [{ address: address(0x1730n), size: 9 }],
  ]);
  expect(functions.flatMap(({ switches }) => switches)).toEqual([
    { from: address(0x1639n), table: address(0x4a8n), size: "checked", first: 0n, otherwise: address(0x1682n), targets: [0x163bn, 0x1673n, 0x1655n, 0x1664n, 0x1646n].map(address) },
    { from: address(0x16a4n), table: address(0x4bcn), size: "inferred", first: 0n, otherwise: null, targets: [0x16a6n, 0x16e2n, 0x16c4n, 0x16d3n, 0x16b5n].map(address) },
  ]);
});
