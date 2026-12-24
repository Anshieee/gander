import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo, type TypeTable } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { describeIncoming } from "./describeIncoming.ts";
import { spreadDeclarations } from "./spread.ts";

const decoder = await openDecoder();

async function read(fixture: string) {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf", fixture)).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return { bytes, image: loaded.image, debug: await readDebugInfo(loaded.image, bytes) };
}

const methods = await read("methods.so"); // built from methods.cpp

/** What the functions get when somebody declares only some records, as C does it: with no namespace. `rename`: other names for symbols. */
function incomingOf({ image, bytes, debug }: typeof methods, records: readonly string[], rename: Record<string, string> = {}) {
  const { types } = debug;
  const plain = (name: string | null) => name && name.replace(/^gfx::|<.*/g, "");
  const declared: TypeTable = {
    ids: [...types.ids].filter((id) => { const type = types.get(id); return type.kind === "struct" && type.name !== null && records.includes(plain(type.name)!); }),
    get: (id) => { const type = types.get(id); return type.kind === "struct" ? { ...type, name: plain(type.name) } : type; },
  };
  const symbols = image.symbols.map((symbol) => ({ ...symbol, name: rename[symbol.name] ?? symbol.name }));
  const open = analyzeImage(decoder, { ...image, symbols, debugSections: [] }, { ...debug, functions: [], globals: [] }, bytes);
  open.declarations.replace("test", { functions: new Map(), headers: new Map(), types: declared });
  for (const _ of spreadDeclarations(open));
  return (name: string) => describeIncoming(open, open.names.find(name)[0]!).map(({ place, text }) => `${place}: ${text}`);
}

test("the name of a method gives its object and its parameters the records that somebody declared", () => {
  const incoming = incomingOf(methods, ["Shape", "Text"]);
  expect(incoming("gfx::Shape::Shape")).toEqual(["rdi: Shape *, from its name"]);
  expect(incoming("gfx::Shape::area")).toEqual(["rdi: Shape *, from its name"]);
  expect(incoming("gfx::Shape::grow")).toEqual(["rdi: Shape *, from its name", "rdx: Shape *, from its name", "rcx: Text *, from its name"]);
  expect(incoming("measure")).toEqual(["rdi: Shape *, from its name"]); // the number is in xmm0
  expect(incoming("total")).toEqual(["rdi: Shape *, from gfx::Shape::area"]);
});

test("a hidden place for the result moves the others, and a method that could be static has no object", () => {
  const incoming = incomingOf(methods, ["Shape", "Text"]);
  expect(incoming("gfx::Shape::describe")).toEqual(["rsi: Shape *, from its name"]);
  expect(incoming("label")).toEqual(["rsi: Shape *, from its name"]);
  expect(incoming("jump")).toEqual(["rsi: Shape *, from label"]);
  for (const name of ["gfx::Shape::smallest", "gfx::Shape::title", "gfx::Shape::chain"]) expect(incoming(name)).toEqual([]);
});

test("a constructor with a table for its virtual bases does not take its parameters from the name", () => {
  const { image, debug, bytes } = methods;
  const at = (name: string) => image.symbols.find((symbol) => symbol.name === name)!.address;
  const symbols = image.symbols.map((symbol) => (symbol.address === at("_ZN3gfx5LayerC2EPNS_4TextEi") ? { ...symbol, sourceName: "for_a_base" } : symbol));
  const incoming = incomingOf({ image: { ...image, symbols }, debug, bytes }, ["Layer", "Text"]);
  expect(incoming("gfx::Layer::Layer")).toEqual(["rdi: Layer *, from its name", "rsi: Text *, from its name"]);
  expect(incoming("for_a_base")).toEqual(["rdi: Layer *, from its name", "rdx: Text *, from Page::Page"]); // what its caller gives says the rest
});

test("a record is not the one of a template, or of one of two classes with its name", () => {
  expect(incomingOf(methods, ["Box"])("Box<long>::get")).toEqual([]);
  const other = "_ZNK2ui5Shape4areaEv"; // ui::Shape::area
  const incoming = incomingOf(methods, ["Shape"], { _ZNK3gfx5Shape4areaEv: other });
  expect([incoming("ui::Shape::area"), incoming("gfx::Shape::grow")]).toEqual([[], []]);
});

test("the parameters after one of two registers are not known", () => {
  const incoming = incomingOf(methods, ["Shape"]);
  expect([incoming("hold"), incoming("pick")]).toEqual([[], []]);
});

test("two names at one address must say the same", () => {
  for (const [own, other] of [["_ZNK3gfx5Shape4areaEv", "_ZNK3gfx6Circle4areaEv"], ["_Z5labelPN3gfx5ShapeE", "_Z5otherPN3gfx4TextE"]] as const) {
    const symbol = methods.image.symbols.find(({ name }) => name === own)!;
    const image = { ...methods.image, symbols: [...methods.image.symbols, { ...symbol, name: other }] };
    expect(incomingOf({ ...methods, image }, ["Shape", "Text"])(own)).toEqual([]);
  }
});

test("the name of a static function does not say what the compiler gives it", () => {
  const symbols = methods.image.symbols.map((symbol) => (symbol.name === "_Z7measuredPN3gfx5ShapeE" ? { ...symbol, name: "_ZL7measuredPN3gfx5ShapeE", binding: "local" as const } : symbol));
  expect(incomingOf({ ...methods, image: { ...methods.image, symbols } }, ["Shape"])("measure")).toEqual([]);
});
