import { expect, test } from "bun:test";
import { join } from "node:path";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { createNode, type Node } from "./node.ts";
import { stackPart } from "./solveTypes.ts";

// Built from declared.c.
const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/declared.so")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const { types, functions } = await readDebugInfo(loaded.image, bytes);

/** The address of a place of the stack that some functions get as their first parameter. */
const givenTo = (...names: string[]): Node => {
  const claims = names.map((name) => ({ types, id: functions.find((entry) => entry.name === name)!.parameters[0]!.type!, origin: { kind: "debugInfo" as const } }));
  return { ...createNode(), claims };
};
const pathAt = (places: [number, Node][], offset: number) => stackPart(new Map(places), offset, 4)?.path ?? null;

test("the largest record that has the others inside gives the name", () => {
  expect(pathAt([[0, givenTo("start")], [16, givenTo("push")]], 24)).toBe(".lanes[1].length");
  expect(pathAt([[16, givenTo("push")], [0, givenTo("start")]], 24)).toBe(".lanes[1].length");
});

test("a record that does not have the closest one at that offset is another variable", () => {
  expect(pathAt([[0, givenTo("start")], [8, givenTo("push")]], 16)).toBe(".length");
  expect(pathAt([[0, givenTo("start")], [16, givenTo("parse")]], 16)).toBe(".fd");
});

test("two functions that get the same address agree when one record starts with the other", () => {
  expect(pathAt([[0, givenTo("release", "use_client")]], 4)).toBe(".base.kind");
  expect(pathAt([[0, givenTo("use_client", "release")]], 4)).toBe(".base.kind");
  expect(pathAt([[0, givenTo("parse", "start")]], 0)).toBeNull();
});
