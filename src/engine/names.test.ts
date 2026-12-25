import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../decoder/index.ts";
import { loadImage, readDebugInfo } from "../loaders/index.ts";
import { address } from "../shared/index.ts";
import { analyzeImage } from "./openImage.ts";
import { search } from "./search/search.ts";

async function open(file: string) {
  const bytes = await Bun.file(join(import.meta.dir, "../../tests/fixtures/elf", file)).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
}

test("a function shows its name in the source, and its symbol still finds it", async () => {
  const { names } = await open("shapes.so");
  const area = address(0x1360n);
  expect(names.ofFunction(area)).toBe("shapes::Square::area");
  expect(names.find("shapes::Square::area")).toEqual([area]);
  expect(names.find("_ZNK6shapes6Square4areaEv")).toEqual([area]);
});

test("without debug information, the names in the source come from the symbols", async () => {
  const { names } = await open("names.so");
  expect(names.ofFunction(address(0x1080n))).toBe("Square::area");
  expect(names.find("_ZNK6Square4areaEv")).toEqual(names.find("Square::area"));
  // The part that the compiler took out of a function is not the function.
  expect(names.ofFunction(address(0x1070n))).toBe("Square::grow.cold");
  expect(names.find("Square::grow")).toEqual([address(0x10c0n), address(0x10d0n)]);
  expect(names.find("_ZN6Square4growEi")).toEqual([address(0x10c0n)]);
  expect(names.find("fail")).toEqual(names.find("_Z4failPKc"));
  expect(names.find("fail")).toHaveLength(1);
});

test("a search looks at the names in the source, and at those of symbols only when it starts like one", async () => {
  const opened = await open("names.so");
  const found = (text: string) => search(opened, text, 50).hits.map(({ name }) => name);
  expect(found("grow").sort()).toEqual(["Square::grow", "Square::grow", "Square::grow.cold"]);
  // `EPKS_` is only in the types of the parameters.
  expect(found("EPKS")).toEqual([]);
  expect(found("_ZN6Square4growEPKS_")).toEqual(["_ZN6Square4growEPKS_", "_ZN6Square4growEPKS_.cold"]);
});

test("main has its name without symbols, until something else has it", async () => {
  const bytes = await Bun.file(join(import.meta.dir, "../../tests/fixtures/elf/crash")).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const main = loaded.image.symbols.find(({ name }) => name === "main")!.address;
  const stripped = { ...loaded.image, symbols: [], debugSections: [], functionHints: loaded.image.functionHints.filter(({ origin }) => origin !== "symbol") };
  const opened = analyzeImage(await openDecoder(), stripped, await readDebugInfo(stripped, new Uint8Array()), bytes);
  expect(opened.names.find("main")).toEqual([main]);
  expect(opened.names.ofFunction(main)).toBe("main");
  expect(search(opened, "main", 1).hits).toMatchObject([{ name: "main", place: { at: main } }]);

  const other = [...opened.functions].find(({ address }) => address !== main)!.address;
  opened.edits.add({ kind: "name", address: other, value: "main", by: "user", reason: null });
  expect(opened.names.find("main")).toEqual([other]);
  expect(opened.names.ofFunction(main)).toBe(`sub_${main.toString(16)}`);
});
