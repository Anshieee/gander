import { afterAll, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import { at, discover } from "../discovery/testDiscover.ts";
import { analysisOf, analyzeImage } from "../openImage.ts";
import { readAnalysis, writeAnalysis } from "../storage/analysisFile.ts";
import { keyOfCorrections } from "./corrections.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(folder, { recursive: true }));

/** The size of the function at the start of the code, which ends at the first call that does not come back. */
function sizeWith(hex: string, returns: readonly [Address, boolean][], imports: Parameters<typeof discover>[1] = {}): number {
  const [first] = discover(hex, imports, undefined, { returns: new Map(returns) });
  return first!.kind === "code" ? first!.ranges.reduce((sum, { size }) => sum + size, 0) : 0;
}

test("what the user says about a function wins over its code", () => {
  // 0: call 16; 5: call 16; 10: ret; 11: int3; 16: ret, or ud2
  const calls = `e80b000000 e806000000 c3 ${"cc".repeat(5)}`;
  expect([sizeWith(`${calls} c3`, []), sizeWith(`${calls} c3`, [[at(16), false]])]).toEqual([11, 5]);
  expect([sizeWith(`${calls} 0f0b`, []), sizeWith(`${calls} 0f0b`, [[at(16), true]])]).toEqual([5, 11]);
});

test("what the user says about a call wins over its function, and only there", () => {
  // 0: nop; 1: call 16; 6: call 16; 11: ret; 12: int3; 16: ret
  const code = `90 e80a000000 e805000000 c3 ${"cc".repeat(4)} c3`;
  expect(sizeWith(code, [[at(6), false]])).toBe(11);
  expect(sizeWith(code, [[at(16), false], [at(1), true]])).toBe(11);
});

test("a correction where a function starts is about the function, also when its first instruction is a call", () => {
  // 0: call 16; 5: ret; 16: call 24; 21: ret; 24: ret
  const code = `e80b000000 c3 ${"cc".repeat(10)} e803000000 c3 cccc c3`;
  const [caller, called] = discover(code, {}, undefined, { returns: new Map([[at(16), false]]) });
  expect([caller, called].map((found) => found?.kind === "code" && found.ranges[0]!.size)).toEqual([5, 6]);
});

test("the correction of an import counts for all its stubs and slots", () => {
  // 0: call 16; 5: call [0x1100]; 11: ret; 12: int3; 16: endbr64; 20: jmp [0x1100]
  const code = `e80b000000 ff15f5000000 c3 ${"cc".repeat(4)} f30f1efa ff25e6000000`;
  const imports = { imports: [{ name: "error", sourceName: "error", kind: "function", optional: false, from: { kind: "any" }, slots: [at(0x100)] }] } as const;
  expect([sizeWith(code, [], imports), sizeWith(code, [[at(0x100), false]], imports), sizeWith(code, [[at(0x100), false], [at(5), true]], imports)]).toEqual([12, 5, 5]);
});

test("the cache has the analysis without corrections and the last one with them", async () => {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/crash")).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind === "unsupported") throw new Error(loaded.reason);
  const result = analysisOf(analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes))!;
  const keys = ["", ...[true, false].map((does) => keyOfCorrections({ returns: new Map([[at(0), does]]) }))];
  for (const key of keys) await writeAnalysis(folder, "file", result, key);
  expect(keys.map((key) => readAnalysis(folder, "file", key) !== null)).toEqual([true, false, true]);
  expect((await readdir(folder)).toSorted()).toEqual(["file.analysis", "file.corrected.analysis"]);
});
