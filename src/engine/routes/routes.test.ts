import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { hex } from "../../shared/index.ts";
import { analyzeImage } from "../openImage.ts";
import type { Step } from "./callers.ts";
import { findRoutes } from "./findRoutes.ts";

const decoder = await openDecoder();

/** Gives the routes to a function as text. The expected calls come from llvm-objdump. */
async function open(name: string, change: (bytes: Uint8Array) => void = () => {}) {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf", name)).bytes();
  change(bytes);
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const opened = analyzeImage(decoder, loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
  const way = (steps: readonly Step[]) => steps.map(({ at, isAddress }) => `${isAddress ? "&" : ""}${hex(at)}`);
  const find = (text: string) => opened.names.find(text)[0]!;
  return (target: string, source?: string) => {
    const { routes, pointers } = findRoutes(opened, find(target), source === undefined ? null : find(source));
    return [...routes.map(({ from, toSource, toTarget }) => [from.kind === "outside" ? "outside" : from.name, way(toSource), way(toTarget)]), ...pointers.map(hex)];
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
