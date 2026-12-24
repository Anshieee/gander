import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import { analyzeImage, openImage } from "../openImage.ts";
import { Links } from "./links.ts";
import { Session } from "./session.ts";

const decoder = await openDecoder();

async function read(name: string) {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf", name)).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return [decoder, loaded.image, await readDebugInfo(loaded.image, bytes), bytes] as const;
}

test("questions during the analysis do not change what it finds", async () => {
  for (const name of ["hello", "switches.so"]) {
    const input = await read(name);
    const opened = openImage(...input);
    const session = new Session(opened, name, new Links(name));
    for (const _ of opened.functions.discover()) {
      session.refresh();
      for (const row of session.functions("all", address(0n), 100).rows) session.listing(row.address, row.address, 100);
    }
    expect([...opened.functions]).toEqual([...analyzeImage(...input).functions]);
  }
});

test("a function that the analysis did not find yet is worth waiting for", async () => {
  const opened = openImage(...await read("crash"));
  const session = new Session(opened, "crash", new Links("crash"));
  const at = address(0x1030n);
  expect(session.findPlace(at)).toMatchObject({ place: { kind: "data" }, canChange: true });
  expect(session.findPlace(opened.image.mappings[0]!.address)).toMatchObject({ canChange: false });
  for (const _ of opened.functions.discover());
  expect(session.findPlace(at)).toEqual({ place: { kind: "code", function: at, at }, canChange: false });
});

test("a part of a list has the rows around an address, even one after the end", async () => {
  const session = new Session(analyzeImage(...await read("hello")), "hello", new Links("hello"));
  const all = session.functions("all", address(0n), 100).rows;
  expect(all).toHaveLength(7);
  expect(session.functions("all", all[3]!.address, 2)).toEqual({ first: 1, total: 7, rows: all.slice(1, 5) });
  expect(session.functions("all", address(2n ** 64n - 1n), 2)).toEqual({ first: 5, total: 7, rows: all.slice(5) });
});

test("a search finds each function once, by any of its names or by an address inside it", async () => {
  const session = new Session(analyzeImage(...await read("shapes.so")), "shapes.so", new Links("shapes.so"));
  const area = { kind: "code", function: 0x1360n, at: 0x1360n };
  const only = (text: string) => session.search(text).hits.filter(({ place }) => place.at === area.at);
  expect(only("squarearea")).toMatchObject([{ place: area, name: "shapes::Square::area" }]);
  expect(only("_ZNK6shapes6Square4areaEv")).toMatchObject([{ place: area, name: "_ZNK6shapes6Square4areaEv" }]);
  for (const text of ["0x1361", "1361"]) expect(session.search(text).hits[0]).toMatchObject({ place: { ...area, at: 0x1361n } });
  expect(session.search("zzzz")).toEqual({ hits: [], more: 0 });
});
