import { afterAll, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { at, discover } from "../discovery/testDiscover.ts";
import { analysisOf, analyzeImage } from "../openImage.ts";
import { readAnalysis, writeAnalysis } from "../storage/analysisFile.ts";
import { isTargets, keyOfCorrections, NO_CORRECTIONS, parseTargets, type Targets, targetsText } from "./corrections.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(folder, { recursive: true }));

/** The size of the function at the start of the code, which ends at the first call that does not come back. */
function sizeWith(hex: string, returns: readonly [Address, boolean][], imports: Parameters<typeof discover>[1] = {}): number {
  const [first] = discover(hex, imports, undefined, { ...NO_CORRECTIONS, returns: new Map(returns) });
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
  const [caller, called] = discover(code, {}, undefined, { ...NO_CORRECTIONS, returns: new Map([[at(16), false]]) });
  expect([caller, called].map((found) => found?.kind === "code" && found.ranges[0]!.size)).toEqual([5, 6]);
});

test("the correction of an import counts for all its stubs and slots", () => {
  // 0: call 16; 5: call [0x1100]; 11: ret; 12: int3; 16: endbr64; 20: jmp [0x1100]
  const code = `e80b000000 ff15f5000000 c3 ${"cc".repeat(4)} f30f1efa ff25e6000000`;
  const imports = { imports: [{ name: "error", sourceName: "error", kind: "function", optional: false, from: { kind: "any" }, slots: [at(0x100)] }] } as const;
  expect([sizeWith(code, [], imports), sizeWith(code, [[at(0x100), false]], imports), sizeWith(code, [[at(0x100), false], [at(5), true]], imports)]).toEqual([12, 5, 5]);
});

const startsWith = (hex: string, starts: readonly [Address, boolean][], options: Parameters<typeof discover>[1] = {}) =>
  discover(hex, options, undefined, { ...NO_CORRECTIONS, starts: new Map(starts) }).map((found) => [found.address, found.kind === "code" && found.ranges.map(({ address, size }) => [address, size])]);

test("where the user says that no function starts, the code belongs to the one before", () => {
  // 0: call 8; 5: ret; 6: int3; 8: nop; 9: ret
  const code = "e803000000 c3 cccc 90 c3";
  expect(startsWith(code, [])).toEqual([[at(0), [[at(0), 6]]], [at(8), [[at(8), 2]]]]);
  expect(startsWith(code, [[at(8), false]])).toEqual([[at(0), [[at(0), 6], [at(8), 2]]]]);
  // Also when the file says it. Then nothing gets to the code.
  const functionHints = [at(0), at(6)].map((address) => ({ address, origin: "symbol" }) as const);
  expect(startsWith("90 90 90 90 c3 cc 90 c3", [[at(6), false]], { functionHints })).toEqual([[at(0), [[at(0), 5]]]]);
  // Nothing is before the first function.
  expect(startsWith("c3 cc e8f9ffffff c3", [[at(0), false]], { functionHints: [{ address: at(2), origin: "symbol" }] })).toEqual([[at(2), [[at(2), 6]]]]);
});

test("a function starts where the user says it, also in the middle of an instruction", () => {
  // 0: mov eax, 0xc3; 5: ret. At 1 there is a ret.
  expect(startsWith("b8c3000000 c3", [])).toEqual([[at(0), [[at(0), 6]]]]);
  expect(startsWith("b8c3000000 c3", [[at(1), true]]).map(([start]) => start)).toEqual([at(0), at(1)]);
});

test("the targets of a jump are the ones that the user says, one by one or in a table", () => {
  // 0: jmp rax; 2: ret; 3: int3; 4: ret; 5: int3; 6: ret. The data starts at 0x2000.
  const code = "ffe0 c3 cc c3 cc c3";
  const jumpWith = (targets?: Targets, data?: BigUint64Array<ArrayBuffer>) => {
    const [found] = discover(code, {}, data, targets && { ...NO_CORRECTIONS, targets: new Map([[at(0), targets]]) });
    return found!.kind === "code" && { switches: found!.switches, sizes: found!.ranges.map(({ size }) => size), unknown: found!.computedJumps.length };
  };
  expect(jumpWith()).toEqual({ switches: [], sizes: [2], unknown: 1 });
  const targets = [at(4), at(2)];
  const found = (table: Address | null) => ({ switches: [{ from: at(0), table, targets, first: null, otherwise: null, size: "told" }], sizes: [3, 1], unknown: 0 });
  expect(jumpWith({ kind: "addresses", addresses: targets })).toEqual(found(null) as never);
  const table = address(0x2000n);
  expect(jumpWith({ kind: "table", table, entries: 2 }, new BigUint64Array(targets))).toEqual(found(table) as never);
  const distances = new Int32Array(targets.map((to) => Number(to - table)));
  expect(jumpWith({ kind: "table", table, entries: 2 }, new BigUint64Array(distances.buffer))).toEqual(found(table) as never);
});

test("targets are the same after they were text, and other text is not one", () => {
  const all: Targets[] = [{ kind: "table", table: at(0), entries: 60 }, { kind: "addresses", addresses: [at(1), at(2)] }];
  expect(all.map((targets) => parseTargets(targetsText(targets)))).toEqual(all);
  expect([...all.map(targetsText), "table:0x10", "table:0x10:0", "0x10 ", "", "main"].map(isTargets)).toEqual([true, true, false, false, false, false, false]);
});

test("the cache has the analysis without corrections and the last one with them", async () => {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/crash")).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind === "unsupported") throw new Error(loaded.reason);
  const result = analysisOf(analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes))!;
  const keys = ["", ...[true, false].map((does) => keyOfCorrections({ ...NO_CORRECTIONS, returns: new Map([[at(0), does]]) }))];
  for (const key of keys) await writeAnalysis(folder, "file", result, key);
  expect(keys.map((key) => readAnalysis(folder, "file", key) !== null)).toEqual([true, false, true]);
  expect((await readdir(folder)).toSorted()).toEqual(["file.analysis", "file.corrected.analysis"]);
});
