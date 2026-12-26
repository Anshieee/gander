import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { imageName } from "../../debugger/qemu/startQemu.ts";
import { PROGRAM, WRITES } from "../../debugger/testServer.ts";
import { openDecoder } from "../../decoder/index.ts";
import { analyzeImage, type Condition, LibraryStore, type MemoryQuestion, parseCondition, parseMemoryQuestion, qemuProgram, runProgram } from "../../engine/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { address, hex } from "../../shared/index.ts";
import { fileNames } from "./fileNames.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(folder, { recursive: true }));
const hasQemu = Bun.which("docker") !== null && (await Bun.$`docker image inspect ${await imageName()}`.quiet().nothrow()).exitCode === 0;

async function open(path: string) {
  const bytes = await Bun.file(path).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
}

test("a name has the size of the variable that starts there", async () => {
  const names = fileNames(await open(WRITES));
  expect(names.find("counter")).toBe(0x404080n as never);
  expect([names.sizeAt(address(0x404080n)), names.sizeAt(address(0x404081n)), names.has(address(0x404081n)), names.has(address(0x10n))]).toEqual([8, null, true, false]);
  expect(names.find("nothing")).toEqual({ problem: expect.stringContaining("there is nothing at nothing") });
});

test.skipIf(!hasQemu)("a place of the file is the same one in a program that moved", async () => {
  const program = await open(PROGRAM);
  const main = program.names.find("main")[0]!;
  const names = fileNames(program);
  const condition = parseCondition("u32[main]==0xfa1e0ff3 && u32[handled]==0", names) as Condition; // endbr64
  const reads = ["main:4", `${hex(main)}:4`, "handled", "u64[rdi*0]:4"].map((text) => parseMemoryQuestion(text, names) as MemoryQuestion);
  const stops = await runProgram(program, PROGRAM, await qemuProgram(program.image, PROGRAM, [], { words: "" }), async () => null, new LibraryStore(folder), { places: [{ text: "main", address: main }], condition, reads, stops: 1, seconds: 20 }, () => {});
  if ("problem" in stops) throw new Error(stops.problem);
  const [byName, byAddress, variable, nowhere] = stops[0]!.memory;
  expect(byName).toMatchObject({ bytes: program.memory.read(main, 4), problem: null });
  expect(byName!.address).not.toBe(main);
  expect(byAddress).toEqual({ ...byName!, read: hex(main) });
  expect(nowhere).toMatchObject({ address: null, bytes: null, problem: "the process does not have the memory that says where it is" });
  expect(variable).toMatchObject({ bytes: new Uint8Array(4), problem: null });
}, 30_000);
