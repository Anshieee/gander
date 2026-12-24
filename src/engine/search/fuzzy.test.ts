import { expect, test } from "bun:test";
import { fuzzyMatch } from "./fuzzy.ts";

const score = (query: string, target: string) => fuzzyMatch(query, target)!.score;

test("the letters must appear in order, and their case does not matter", () => {
  expect(fuzzyMatch("PC", "parse_chunk")?.positions).toEqual([0, 6]);
  expect(fuzzyMatch("cp", "parse_chunk")).toBeNull();
});

test("the best place counts, not the first one", () => {
  expect(fuzzyMatch("ab", "a_____ab")?.positions).toEqual([6, 7]);
});

test("letters that start words or are together score higher", () => {
  expect(score("pc", "parse_chunk")).toBeGreaterThan(score("pc", "epoch"));
  expect(score("pc", "parseChunk")).toBeGreaterThan(score("pc", "epoch"));
  expect(score("read", "thread")).toBeGreaterThan(score("read", "rxexaxd"));
});
