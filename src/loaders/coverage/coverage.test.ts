import { expect, test } from "bun:test";
import { computeCoverage } from "./coverage.ts";

test("each byte belongs to the claim that says the most, and the rest is padding or unknown", () => {
  const bytes = new Uint8Array(100).fill(1);
  bytes.fill(0, 90);
  const coverage = computeCoverage(bytes, [
    { offset: 0n, size: 80n, level: "mapped", what: "segment" },
    { offset: 10n, size: 30n, level: "section", what: "names" },
    { offset: 30n, size: 20n, level: "section", what: "overlaps" },
    { offset: 5n, size: 10n, level: "decoded", what: "header" },
    { offset: 20n, size: 5n, level: "decoded", what: "table" },
    { offset: 85n, size: 5n, level: "decoded", what: "end" },
  ]);
  expect(coverage.map(({ offset, size, kind, what }) => [Number(offset), Number(size), kind, what])).toEqual([
    [0, 5, "recognized", "segment"],
    [5, 10, "decoded", "header"],
    [15, 5, "recognized", "names"],
    [20, 5, "decoded", "table"],
    [25, 15, "recognized", "names"],
    [40, 10, "recognized", "overlaps"],
    [50, 30, "recognized", "segment"],
    [80, 5, "unknown", ""],
    [85, 5, "decoded", "end"],
    [90, 10, "padding", ""],
  ]);
});
