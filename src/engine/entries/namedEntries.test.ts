import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { locate } from "../session/place.ts";
import { describeUse, entryText } from "../uses/describeUse.ts";
import { findUses } from "../uses/findUses.ts";
import { analyzeImage, openImage } from "../openImage.ts";

const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/entries.so")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const { image } = loaded;
const debug = await readDebugInfo(image, bytes);
const decoder = await openDecoder();
const open = analyzeImage(decoder, image, debug, bytes);

/** What the pointers to a function or a string say about their record. */
const entriesOf = (name: string) => findUses(open, locate(open, open.names.find(name)[0]!)!).flatMap((use) => (use.kind === "pointer" ? [describeUse(open, use).entry] : [])).flatMap((entry) => (entry ? [entryText(open, entry)] : []));

test("a function in a table has the name of its record, before or after it", () => {
  expect(["get", "set", "del", "ping", "echo"].map((name) => entriesOf(name)[0])).toEqual(["get", "set", "del", "ping", "echo"].map((name) => `entry "${name}"`));
  // The name of the record before is closer, and gander does not take it.
  expect(["sine", "cosine", "tangent", "root"].map((name) => entriesOf(name)[0])).toEqual(["sin", "cos", "tan", "sqrt"].map((name) => `entry "${name}"`));
});

test("a function does not get the name of the next record, also when another table follows", () => {
  expect(["home", "status", "clients", "ports"].map((name) => entriesOf(name)[0])).toEqual(["/", "/status", "/clients", "/ports"].map((name) => `entry "${name}"`));
});

test("records without a function do not make two records look like one", () => {
  expect(["always", "often", "never", "rarely"].map((name) => entriesOf(name)[0])).toEqual(["read", "write", "close", "sync"].map((name) => `entry "${name}"`));
});

test("a table of four functions that no code uses has names", () => {
  expect(["processor", "space", "tasks", "files"].map((name) => entriesOf(name)[0])).toEqual(["cpu", "memory", "tasks", "files"].map((name) => `entry "${name}"`));
});

test("a text that is the same in all the records is not a name", () => {
  expect(["one", "two", "three", "four"].flatMap(entriesOf)).toEqual([]);
});

test("the pointer to a name says which function it is, and before the analysis ends there is nothing", () => {
  const names = [...open.pointers.to(0, 2 ** 32 - 1)].map(({ at }) => open.entries.at(at)).filter((entry) => entry?.pointsTo === "name").map((entry) => open.names.ofFunction(entry!.function));
  expect(names.sort()).toEqual(["always", "clients", "cosine", "del", "echo", "files", "get", "home", "never", "often", "ping", "ports", "processor", "rarely", "root", "set", "sine", "space", "status", "tangent", "tasks"]);
  const early = openImage(decoder, image, debug, bytes);
  expect([...early.pointers.to(0, 2 ** 32 - 1)].filter(({ at }) => early.entries.at(at) !== null)).toEqual([]);
});
