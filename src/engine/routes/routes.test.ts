import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { hex } from "../../shared/index.ts";
import { analyzeImage } from "../openImage.ts";
import { type Step, throughText } from "./callers.ts";
import { findRoutes } from "./findRoutes.ts";

const decoder = await openDecoder();

/** Gives the routes to a function as text. The expected calls come from llvm-objdump. */
async function open(name: string, change: (bytes: Uint8Array) => void = () => {}) {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf", name)).bytes();
  change(bytes);
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const opened = analyzeImage(decoder, loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
  const way = (steps: readonly Step[]) => steps.map((step) => {
    const through = throughText(step);
    return `${step.isAddress ? "&" : ""}${hex(step.at)}${through && ` ${through}`}`;
  });
  const find = (text: string) => opened.names.find(text)[0]!;
  return (target: string, source?: string) => {
    const { routes, pointers, uncalled } = findRoutes(opened, find(target), source === undefined ? null : find(source));
    return [...routes.map(({ from, toSource, toTarget }) => [from.kind === "outside" ? "outside" : from.name, way(toSource), way(toTarget)]), ...pointers.map(hex), ...uncalled.map(({ start, toTarget }) => ["nothing calls", hex(start), way(toTarget)])];
  };
}

test("one function reaches both the input and the target, and the shortest route is first", async () => {
  const records = await open("records");
  expect(records("0x1001a60")).toEqual([
    ["fread", ["0x10018a2"], ["0x10018dc", "0x10019ec"]],
    ["outside", [], ["&0x1001834", "0x10018dc", "0x10019ec"]], // the entry point gives main to libc
  ]);
  expect(records("0x1001850")[0]).toEqual(["fread", ["0x10018a2"], []]); // it calls fread itself
  expect(records("0x1001820")).toEqual([["outside", [], []], ["fread", ["&0x1001834", "0x10018a2"], []]]);
});

test("a route can start in any function or import", async () => {
  const network = await open("network.so");
  expect(network("socket", "getaddrinfo")).toEqual([["getaddrinfo", ["0x1841"], ["0x1875"]]]);
  expect(network("add", "dial")).toEqual([]);
  // main calls dial through a stub.
  expect(network("dial", "main")).toEqual([["main", [], ["0x19d0"]]]);
  expect(network("dial")).toEqual([["outside", [], []]]);
});

test("a function that only a pointer has says where the callers end", async () => {
  expect((await open("values.so"))("twice")).toEqual(["0x3708"]);
  const call = (at: number, to: number) => (bytes: Uint8Array) => {
    bytes[at] = 0xe8;
    new DataView(bytes.buffer).setInt32(at + 1, to - at - 5, true);
  };
  expect((await open("values.so", call(0x5e0, 0x5e0)))("twice")).toEqual(["0x3708"]); // it calls itself
  expect((await open("values.so", call(0x5f0, 0x5e0)))("twice")).toEqual([["outside", [], ["0x15f0"]]]); // another one calls it
});

test("a route goes through the call that takes the function from a table or a variable", async () => {
  const program = await open("called");
  // The entry point gives main to libc, main calls run, and that has `commands[i].run`, 8 bytes after the start of `commands`.
  expect(program("half")).toEqual([["outside", [], ["&0x1001abd", "0x10022c5", "0x1001c1a in the table 0x10033e8"]]]);
  expect(program("twice", "back")).toEqual([["back", [], ["0x1001bc8 in the table 0x10033c0"]]]);
  const library = await open("called.so");
  expect(library("twice", "table")).toEqual([["table", [], ["0x2014 in the table 0x34d0"]]]);
  expect(library("twice", "before")).toEqual([["before", [], ["0x22dd in the table 0x34d0"]]]); // its code has the address of the place before the table
  expect(library("add", "changes")).toEqual([["changes", [], ["0x20e4 at first"]]]);
  expect(library("strcmp", "imported")).toEqual([["imported", [], ["0x2147 at first"]]]);
  expect(library("take", "changing")).toEqual([["changing", [], ["0x21b1 in the table 0x4700, at first"]]]);
  expect(library("twice", "given")).toEqual([]);
});

test("the input and the function can both be only in tables", async () => {
  const routes = (await open("sources"))("0x1001630");
  expect(routes).toEqual([
    ["recv", ["0x10015e4 in the table 0x10026f0"], ["0x1001602 in the table 0x1002708"]],
    ["read", ["0x10015e4 in the table 0x10026f0", "0x100162b"], ["0x1001602 in the table 0x1002708"]],
    ["outside", [], ["&0x100159d", "0x10015bb", "0x1001602 in the table 0x1002708"]],
  ]);
});

test("when nothing outside gets to a function, it says which functions nothing calls", async () => {
  const program = await open("called");
  expect(program("given")).toEqual([["nothing calls", "0x1002270", []]]);
  expect(program("add")).toEqual([["outside", [], ["&0x1001abd", "0x10022c5", "0x1001c1a in the table 0x10033e8"]]]);
});
