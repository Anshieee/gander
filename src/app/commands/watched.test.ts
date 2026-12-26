import { expect, test } from "bun:test";
import { join } from "node:path";
import { WRITES } from "../../debugger/testServer.ts";
import { openDecoder } from "../../decoder/index.ts";
import { analyzeImage } from "../../engine/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import { findWatched } from "./watched.ts";

const bytes = await Bun.file(WRITES).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const open = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
const find = (text: string) => findWatched(open, "writes", text);

test("what to watch is a variable, a place with a size, or an address of the process", () => {
  expect(find("write:counter")).toMatchObject({ name: "counter", at: { path: "writes", address: 0x404080n }, size: 8 });
  expect(find("write:name")).toMatchObject({ size: 16 });
  expect(find("write:name+0x4:2")).toMatchObject({ name: "name+0x4", at: { address: 0x404074n }, size: 2 });
  expect(find("write:0x7f3a10:0x10")).toMatchObject({ name: "0x7f3a10", at: 0x7f3a10n, size: 16 }); // the file does not have it
});

test("the place can be a sum, in the file and out of it", () => {
  expect(find("write:0x567960+0x150:4")).toEqual({ name: "0x567960+0x150", at: address(0x567ab0n), size: 4 });
  expect(find("write:0x404070+0x10")).toMatchObject({ at: { path: "writes", address: 0x404080n }, size: 8 });
  expect(find("write:name+4*2:2")).toMatchObject({ at: { path: "writes", address: 0x404078n }, size: 2 });
});

test("without debug information, the symbol says the size", async () => {
  const path = join(import.meta.dir, "../../../tests/fixtures/elf/globals");
  const bytes = await Bun.file(path).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const globals = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
  expect(findWatched(globals, path, "write:flag")).toMatchObject({ name: "flag", size: 30 });
});

test("a place that gander cannot watch says what is missing", () => {
  const problem = (text: string) => (find(text) as { problem: string }).problem;
  expect(problem("write:")).toContain("has no place");
  expect(problem("write:0x7f3a10")).toBe("gander does not know how many bytes 0x7f3a10 has. Say it, as in write:0x7f3a10:8");
  expect(problem("write:counter:0")).toContain("has to be from 1 to 4096 bytes");
  expect(problem("write:nothing")).toContain("nothing");
  expect(problem("write:counter+0x100000:8")).toContain("there is nothing at counter+0x100000");
  for (const place of ["rsp+8", "0x10-0x20", "u64[0x404080]"]) expect(problem(`write:${place}:8`)).toContain(`there is nothing at ${place}`);
});
