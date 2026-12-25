import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readArchive, readDebugInfo } from "../../loaders/index.ts";
import { openImage } from "../openImage.ts";
import type { Library } from "./library.ts";
import { readLibrary, writeLibrary } from "./libraryFile.ts";
import { makeLibrary } from "./makeLibrary.ts";
import { Matcher } from "./matcher.ts";
import { Program } from "./program.ts";
import { indexShelf, Shelf } from "./shelf.ts";

const FIXTURES = join(import.meta.dir, "../../../tests/fixtures/library");
const folder = await mkdtemp(join(tmpdir(), "gander-known-"));
afterAll(() => rm(folder, { recursive: true }));
const decoder = await openDecoder();

const learn = async (file: string) => makeLibrary({ name: file, version: "1" }, [await Bun.file(join(FIXTURES, file)).bytes()], decoder)!;

/** Opens the program, which has no symbols, with one library. */
async function open(file: string) {
  const shelf = join(folder, file);
  await writeLibrary(join(shelf, "one.known"), await learn(file));
  await indexShelf(shelf);
  const bytes = await Bun.file(join(FIXTURES, "program")).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return openImage(decoder, loaded.image, await readDebugInfo(loaded.image, bytes), bytes, { shelves: [Shelf.open(shelf)!] });
}

const namesOf = ({ functions, names }: Awaited<ReturnType<typeof open>>) => functions.addresses(0, functions.count).map((at) => names.ofFunction(at));

const FOUND = ["add_item", "mix", "remove_item", "replace_item", "count_even", "count_even", "size_of_name", "by_name", "by_size"];

test("the functions of a library have their names in a program without symbols", async () => {
  const opened = await open("libitems.a");
  expect(opened.known.all.size).toBe(0); // the functions are not known yet
  for (const _ of opened.functions.discover());
  expect(namesOf(opened)).toEqual(["sub_1001460", "sub_1001480", "sub_1001490", ...FOUND, "sub_10018b0"]);
  const [remove] = opened.names.find("remove_item");
  expect(opened.known.at(remove!)).toMatchObject({ library: { name: "libitems.a", version: "1" }, by: "code" });
  const [count] = opened.names.find("item_count");
  expect(opened.known.at(count!)).toMatchObject({ kind: "data", by: "use" });
  // Nothing tells the two functions apart, so both names find both.
  expect(opened.names.find("count_pairs")).toEqual(opened.names.find("count_even"));
});

test("a function that changed in the library has the name that its caller says", async () => {
  const opened = await open("libolder.a");
  for (const _ of opened.functions.discover());
  expect(namesOf(opened)).toEqual(expect.arrayContaining(FOUND));
  expect(opened.known.at(opened.names.find("remove_item")[0]!)).toMatchObject({ by: "use" });
});

test("a short function of the program that is the same as one of the library has no name", async () => {
  const library = await learn("libitems.a");
  const short = library.parts.find(({ names }) => names[0] === "max_items")!;
  expect(short.fixed).toBeLessThan(16);
  const opened = await open("libitems.a");
  for (const _ of opened.functions.discover());
  expect(opened.names.find("max_items")).toEqual([]);
});

test("functions that are in another order than in the library do not say that it is there", async () => {
  const { image, memory, functions } = await open("libitems.a");
  for (const _ of functions.discover());
  const library = await learn("libitems.a");
  const last = library.parts.length - 1;
  const other = (part: number | null) => (part === null || part > last ? part : last - part);
  const reversed = { ...library, parts: library.parts.map(({ links, ...part }) => ({ ...part, links: links.map((link) => ({ ...link, target: other(link.target) })) })).reverse() };
  const proofsOf = (library: Library) => [...new Matcher(new Program(image, memory), functions.addresses(0, functions.count), [library], (at) => functions.realStart(at)).find().values()].filter(({ isProof }) => isProof).length;
  expect(proofsOf(library)).toBeGreaterThan(5);
  expect(proofsOf(reversed)).toBe(0);
});

test("a function that one library has and another only uses comes from the first one", async () => {
  const { image, memory, functions } = await open("libitems.a");
  for (const _ of functions.discover());
  const [object] = readArchive(await Bun.file(join(FIXTURES, "libitems.a")).bytes());
  const user = makeLibrary({ name: "user", version: null }, [object!.bytes], decoder)!;
  expect(user.outside).toContain("size_of_name");
  const found = new Matcher(new Program(image, memory), functions.addresses(0, functions.count), [user, await learn("libitems.a")], (at) => functions.realStart(at)).find();
  expect([...found.values()].find(({ names }) => names[0] === "size_of_name")).toMatchObject({ library: { name: "libitems.a" }, isOutside: false, by: "code" });
});

test("a library comes back from its file as it was", async () => {
  const library = await learn("libitems.a");
  const path = join(folder, "again.known");
  await writeLibrary(path, library);
  expect(readLibrary(path)).toEqual(library);
});

test("a function with an instruction that the decoder does not know also says what it uses", async () => {
  const { parts } = await learn("newer.o");
  const [code] = parts.filter(({ kind }) => kind === "code");
  expect(code).toMatchObject({ names: ["newer"], links: [{ kind: "relative" }] });
  expect(parts[code!.links[0]!.target!]!.names).toEqual(["value"]);
});
