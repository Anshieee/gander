import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { address } from "../../shared/index.ts";
import { createDataRow, placeOfRow } from "../data/dataRows.ts";
import { createListing } from "../listing/listing.ts";
import { openFile, readEdits } from "../storage/openFile.ts";
import { FileValues } from "../values/fileValues.ts";
import { ValueLines } from "../values/valueLines.ts";
import { type Author, comment, rename } from "./edit.ts";
import { EditFile } from "./editFile.ts";
import { Edits } from "./edits.ts";
import { filterFunctions, markAt, markFunction } from "./mark.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(folder, { recursive: true }));
const VALUES = join(import.meta.dir, "../../../tests/fixtures/elf/values.so");
const USER: Author = { by: "user", reason: null };
const AGENT: Author = { by: "agent", reason: "it adds a number to itself" };
const TWICE = address(0x15e0n);

/** `data`: the folder for the edits, so that each test has its own. */
async function open(data: string, path = VALUES) {
  const file = await openFile(path, { data: join(folder, data), cache: join(folder, "cache") });
  if ("problem" in file) throw new Error(file.problem);
  for (const _ of file.image.functions.discover());
  return file.image;
}

test("a name and a comment are there the next time, in all the places that show them", async () => {
  const first = await open("next");
  const chosen = first.names.find("chosen")[0]!;
  rename(first, TWICE, "double_it", USER);
  rename(first, chosen, "the_choice", USER);
  comment(first, TWICE, "only for tests", USER);
  comment(first, chosen, "points to a word", USER);

  const next = await open("next");
  expect(next.names.ofFunction(TWICE)).toBe("double_it");
  expect(next.names.find("double_it")).toEqual([TWICE]);
  expect(next.names.find("twice")).toEqual([TWICE]); // the name of the file still finds it
  expect(createListing(next, next.functions.at(TWICE)!).map((row) => row.comment)).toEqual(["only for tests", null, null, null, null]);
  const variable = next.variables.at(chosen)!;
  expect(variable.name).toBe("the_choice");
  expect(new ValueLines(new FileValues(next), variable, [], Infinity).between(0, 1)[0]!.comments).toEqual([{ at: chosen, comment: "points to a word" }]);
  const mapping = next.memory.mappingOf(chosen)!;
  expect(createDataRow(next, mapping, 16, placeOfRow(mapping, 16, chosen).index).comments).toEqual([{ at: chosen, comment: "points to a word" }]);
});

test("the user and the agents undo only what is theirs", async () => {
  const image = await open("undo");
  const { edits, names } = image;
  rename(image, TWICE, "by_agent", AGENT);
  rename(image, TWICE, "by_user", USER);
  expect(rename(image, TWICE, "agent_again", AGENT)).toEqual({ problem: 'the user already gave it the name "by_user"' });
  edits.undo("agent");
  expect(names.at(TWICE)).toBe("by_user");
  edits.undo("user");
  expect(names.at(TWICE)).toBe("twice");
  edits.redo("agent");
  expect(names.at(TWICE)).toBe("by_agent");
  edits.redo("user");
  expect(names.at(TWICE)).toBe("by_user");
  expect([edits.redo("user"), edits.redo("agent")]).toEqual([null, null]);

  edits.undo("user");
  rename(image, TWICE, "new_way", USER);
  expect(edits.redo("user")).toBeNull(); // a new edit ends what could be done again
  expect((await readEdits(VALUES, { data: join(folder, "undo"), cache: "" })).history.map(({ value, undone, reason }) => [value, undone, reason])).toEqual([
    ["by_agent", false, AGENT.reason], ["by_user", true, null], ["new_way", false, null],
  ]);
});

test("an empty name gives back the one of the file", async () => {
  const image = await open("empty");
  expect(rename(image, TWICE, "", USER)).toEqual({ problem: "it has no name to take away" });
  rename(image, TWICE, "double_it", USER);
  rename(image, TWICE, "", USER);
  expect(image.names.at(TWICE)).toBe("twice");
});

test("a new name for a stub is for the function behind it", async () => {
  const image = await open("stub", join(import.meta.dir, "../../../tests/fixtures/elf/network.so"));
  rename(image, address(0x19f0n), "connect_to", USER);
  expect([0x1810n, 0x19f0n].map((at) => image.names.at(address(at)))).toEqual(["connect_to", "connect_to"]);
});

test("an edit that would confuse the user is refused, and nothing is written", async () => {
  const image = await open("refused", join(import.meta.dir, "../../../tests/fixtures/elf/hello"));
  const main = address(0x1001690n);
  const stub = image.functions.stubs().next().value![1][0]!;
  const problems = [
    rename(image, main, "sub_401000", USER), rename(image, main, "two words", USER), rename(image, main, "5th", USER), rename(image, main, "a\x1b[2J", USER), rename(image, stub, "mine", USER),
    rename(image, address(1n), "nothing", USER), comment(image, address(main + 2n), "inside an instruction", USER),
  ].map((edit) => "problem" in edit);
  expect(problems).toEqual(problems.map(() => true));
  expect(await readdir(folder)).not.toContain("refused");
});

test("two ganders with the same file see what the other one does", () => {
  const path = join(folder, "shared.db");
  const [one, two] = [new Edits(new EditFile(path, "")), new Edits(new EditFile(path, ""))];
  const high = address(0xffffffff81000000n); // the kernel is there, and SQLite has no unsigned numbers
  one.add({ ...USER, kind: "name", address: high, value: "start_kernel" });
  expect(two.refresh()).toBe(true);
  expect(two.names.get(high)!.value).toBe("start_kernel");
  expect(two.refresh()).toBe(false);
  one.add({ ...USER, kind: "name", address: high, value: "newer" });
  expect(two.undo("user")).toMatchObject({ value: "newer" }); // it did not call refresh
});

test("a file of a newer gander is not touched", () => {
  const path = join(folder, "newer.db");
  new Database(path).run("PRAGMA user_version = 99");
  expect(() => new Edits(new EditFile(path, ""))).toThrow("a newer gander wrote");
});

test("a mark is of the whole function, says why, and an agent does not replace the one of the user", async () => {
  const image = await open("marks", join(import.meta.dir, "../../../tests/fixtures/elf/network.so"));
  const [dial, add, stub] = [address(0x1810n), address(0x18c0n), address(0x19f0n)];
  markFunction(image, address(dial + 1n), "reviewed", AGENT);
  markFunction(image, stub, "suspicious", { by: "user", reason: "no timeout" }); // the stub of dial
  expect(markAt(image, dial)).toEqual({ mark: "suspicious", by: "user", why: "no timeout" });
  expect(markFunction(image, dial, "suspicious", USER)).toMatchObject({ reason: null }); // another reason is a change
  expect(markFunction(image, dial, "suspicious", USER)).toHaveProperty("problem");
  expect(markFunction(image, dial, "reviewed", AGENT)).toHaveProperty("problem");
  expect(markFunction(image, address(0x1a00n), "reviewed", USER)).toHaveProperty("problem"); // an import

  markFunction(image, add, "reviewed", USER);
  expect([filterFunctions(image, "suspicious"), filterFunctions(image, "reviewed")]).toEqual([[dial], [add]]);
  expect(filterFunctions(image, "unmarked").map((at) => image.names.ofFunction(at))).toEqual(["age", "in_order", "not_known", "main"]);
  image.edits.undo("user");
  expect(markAt(image, add)).toBeNull();
});

test("a mark that a part of a function had before is the one of the function", async () => {
  const image = await open("marks of parts", join(import.meta.dir, "../../../tests/fixtures/elf/cold.so"));
  const [update, part] = [address(0x1050n), address(0x1030n)];
  image.edits.add({ ...USER, kind: "mark", address: part, value: "suspicious" });
  expect([markAt(image, update)?.mark, filterFunctions(image, "suspicious"), filterFunctions(image, "unmarked").includes(update)]).toEqual(["suspicious", [update], false]);
  markFunction(image, update, null, USER);
  expect([markAt(image, update), filterFunctions(image, "suspicious")]).toEqual([null, []]);
});

test("a file of the first version gets marks too", () => {
  const path = join(folder, "old.db");
  new Edits(new EditFile(path, "a")).add({ ...USER, kind: "name", address: TWICE, value: "old" });
  new Database(path).run("ALTER TABLE edit DROP COLUMN name; ALTER TABLE edit DROP COLUMN image; ALTER TABLE edit DROP COLUMN discarded; DROP TABLE compiled; PRAGMA user_version = 1");
  const edits = new Edits(new EditFile(path, "a"));
  expect(edits.names.get(TWICE)!.value).toBe("old");
  expect(new Database(path).query("PRAGMA user_version").get()).toEqual({ user_version: 6 });
});
