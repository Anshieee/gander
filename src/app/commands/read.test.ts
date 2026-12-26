import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { imageName } from "../../debugger/qemu/startQemu.ts";
import { PROGRAM, WRITES } from "../../debugger/testServer.ts";
import { openDecoder } from "../../decoder/index.ts";
import { analyzeImage, LibraryStore, type MemoryQuestion, qemuProgram, runProgram } from "../../engine/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { hex } from "../../shared/index.ts";
import { findRead } from "./read.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(folder, { recursive: true }));
const hasQemu = Bun.which("docker") !== null && (await Bun.$`docker image inspect ${await imageName()}`.quiet().nothrow()).exitCode === 0;

async function open(path: string) {
  const bytes = await Bun.file(path).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
}

const writes = await open(WRITES);
const find = (text: string) => findRead(writes, "writes", text);

test("what to read is a place of the file, or one of the process", () => {
  expect(find("counter")).toEqual({ text: "counter", at: { path: "writes", address: 0x404080n as never }, size: "8", isCode: false });
  expect(find("name+0x4:rdx")).toMatchObject({ at: { address: 0x404074n }, size: "rdx" });
  expect(find("0x404080")).toMatchObject({ at: { address: 0x404080n }, size: "8" });
  expect(find("name+0x4")).toMatchObject({ at: { address: 0x404074n }, size: "32" }); // not where the variable starts
  for (const text of ["rsi", "rsp - 8", "16+rsp", "0x7ffe10"]) expect(find(text)).toEqual({ text, at: null, size: "32", isCode: false });
});

test("what is not there says what it can be", () => {
  for (const text of ["7ffe10", "nothing:8", "rsp+1f:8"]) expect(find(text)).toEqual({ problem: expect.stringMatching(/^there is nothing at .*It can be rsi:32.*starts with 0x$/) });
});

test.skipIf(!hasQemu)("a place of the file is the same one in a program that moved", async () => {
  const program = await open(PROGRAM);
  const main = program.names.find("main")[0]!;
  const reads = ["main:4", `${hex(main)}:4`, "handled"].map((text) => findRead(program, PROGRAM, text) as MemoryQuestion);
  const stops = await runProgram(program, PROGRAM, await qemuProgram(program.image, PROGRAM, [], { words: "" }), async () => null, new LibraryStore(folder), { places: [{ text: "main", address: main }], condition: null, reads, stops: 1, seconds: 20 }, () => {});
  if ("problem" in stops) throw new Error(stops.problem);
  const [byName, byAddress, variable] = stops[0]!.memory;
  expect(byName).toMatchObject({ bytes: program.memory.read(main, 4), problem: null });
  expect(byName!.address).not.toBe(main);
  expect(byAddress).toEqual({ ...byName!, read: hex(main) });
  expect(variable).toMatchObject({ bytes: new Uint8Array(4), problem: null });
}, 30_000);
