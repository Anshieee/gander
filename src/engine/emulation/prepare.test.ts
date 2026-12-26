import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { startEmulator } from "../../emulator/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { hex } from "../../shared/index.ts";
import { analyzeImage } from "../openImage.ts";
import { parseArgument } from "./argument.ts";
import { Emulation } from "./emulation.ts";
import { describeEmulation } from "./report.ts";

// Built from prepare.c.
const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/prepare.so")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const open = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);

const channel = startEmulator();
const isBuilt = !("problem" in channel);
if (isBuilt) channel.close();
const emulatorTest = test.skipIf(!isBuilt);

async function emulate(name: string, texts: readonly string[] = [], { seconds = 20, results = {} }: { seconds?: number; results?: Record<string, bigint> } = {}) {
  const given = texts.map((text) => {
    const argument = parseArgument(text, open.names);
    if ("problem" in argument) throw new Error(argument.problem);
    return argument;
  });
  const start = open.names.find(name)[0]!;
  const emulation = await Emulation.start(open, start, given, { results: new Map(Object.entries(results)) });
  if ("problem" in emulation) throw new Error(emulation.problem);
  await emulation.run(seconds);
  const report = await describeEmulation(open, start, emulation);
  emulation.target.close();
  return report;
}

emulatorTest("constructors run before the function, and one that cannot finish changes nothing", async () => {
  const problem = "needs_library did not finish: it calls the import from_another_library";
  expect(await emulate("look_up", ["2"])).toMatchObject({ stopped: "it returned", result: "22", changes: [], constructors: [problem] });
  expect(await emulate("look_up", ["0"], { results: { from_another_library: 70n } })).toMatchObject({ result: "73", constructors: [] });
});

emulatorTest("a load of 16 bytes can go over the end only when its address is a multiple of 16", async () => {
  expect(await emulate("find_end", ["text:hello"])).toMatchObject({ stopped: "it returned", result: "5" });
  // Without a zero, it goes on until nothing of what it reads is good.
  expect(await emulate("find_end", ["bytes:4141414141"])).toMatchObject({ stopped: "it reads argument 1+0x10, and argument 1 has 5 bytes" });
  expect(await emulate("letters_after", ["zeros:24"])).toMatchObject({ stopped: "it reads argument 1+0x18, and argument 1 has 24 bytes" });
  expect(await emulate("letters_after", ["zeros:25"])).toMatchObject({ stopped: "it returned" });
});

emulatorTest("a read before an argument stops the function", async () => {
  expect(await emulate("before", ["text:hi"])).toMatchObject({ stopped: "it reads argument 1-0x1, and argument 1 has 3 bytes" });
});

emulatorTest("the thread and the clock need no system", async () => {
  expect(await emulate("thread")).toMatchObject({ stopped: "it returned", result: "1" });
  expect(await emulate("year")).toMatchObject({ stopped: "it returned", result: "2026" });
});

emulatorTest("a function that uses too much memory, or that never stops asking for it, stops", async () => {
  expect(await emulate("use_all_memory")).toMatchObject({ stopped: "memset uses more memory than the emulator gives" });
  expect(await emulate("allocate_forever", [], { seconds: 0.1 })).toMatchObject({ stopped: "it was stopped while it ran" });
});

emulatorTest("realloc keeps the bytes, and free only takes what malloc gave", async () => {
  expect(await emulate("resize", ["3"])).toMatchObject({ stopped: expect.stringMatching(/^free gets 0x7f8\w+ \(malloc\), which malloc did not give$/) });
  expect(await emulate("resize", ["0"])).toMatchObject({ stopped: expect.stringMatching(/^it reads 0x7f8\w+ \(malloc\), 1 byte before the 0 bytes that malloc gave$/) });
});

emulatorTest("an argument can be a struct with addresses, and a problem names the member", async () => {
  expect(parseArgument('{u8:1 u32:-2 skip:2 u16:3 "a b" 1.5 u8:4}', open.names)).toEqual({
    kind: "memory", bytes: Uint8Array.fromHex(`01000000feffffff00000300${"00".repeat(4)}${"00".repeat(8)}000000000000f83f04${"00".repeat(7)}`), parts: [{ offset: 16, argument: { kind: "memory", bytes: new TextEncoder().encode("a b\0") } }],
  });
  expect(parseArgument("{u8:256}", open.names)).toEqual({ problem: "u8:256 does not fit in 1 bytes" });
  expect(await emulate("inner_letter", ["{u32:1 {text:abc table}}"])).toMatchObject({ stopped: "it returned", result: "98" });
  expect(await emulate("inner_letter", ["{u32:9 {text:abc table}}"])).toMatchObject({ stopped: "it reads *(*(argument 1+0x8)+0x0)+0x9, and *(*(argument 1+0x8)+0x0) has 4 bytes" });
});

emulatorTest("a number that is an address of the file says how to give the address", async () => {
  expect(await emulate("before", [hex(open.names.find("look_up")[0]!)])).toMatchObject({ stopped: expect.stringMatching(/^it reads 0x\w+, and it cannot, because it is only a number\. To give the address, use \.text\+0x\w+$/) });
  expect(parseArgument("--returns", open.names)).toEqual({ problem: "--returns is an option, so it goes before the --" });
});
