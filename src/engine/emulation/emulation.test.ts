import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { startEmulator } from "../../emulator/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { parseArgument, splitArguments } from "./argument.ts";
import { Emulation } from "./emulation.ts";
import { integerOf } from "./integers.ts";
import { describeEmulation } from "./report.ts";

// Built from emulate.c.
const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/emulate.so")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const open = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);

const channel = startEmulator();
const isBuilt = !("problem" in channel);
if (isBuilt) channel.close();
/** The emulator is a program in Rust, which is not needed for the rest of gander. */
const emulatorTest = test.skipIf(!isBuilt);

async function start(name: string, texts: readonly string[], results: Record<string, bigint> = {}) {
  const given = texts.map((text) => {
    const argument = parseArgument(text, open.names);
    if ("problem" in argument) throw new Error(argument.problem);
    return argument;
  });
  return Emulation.start(open, open.names.find(name)[0]!, given, new Map(Object.entries(results)));
}

/** What a function did, without how many instructions it ran. */
async function emulate(name: string, texts: readonly string[], { results = {}, seconds = 20 }: { results?: Record<string, bigint>; seconds?: number } = {}) {
  const emulation = await start(name, texts, results);
  if ("problem" in emulation) return emulation.problem;
  await emulation.run(seconds);
  const effects = await describeEmulation(open, open.names.find(name)[0]!, emulation);
  emulation.target.close();
  return effects.filter(({ what }) => what !== "instructions").map(({ what, value }) => `${what}: ${value}`);
}

emulatorTest("a function gets its arguments and gives its result", async () => {
  expect(await emulate("mix", ["1.5", "2.0", "-3"])).toEqual(["stopped: it returned", "result: 0"]);
  expect(await emulate("sum", ["1", "2", "3", "4", "5", "6", "7", "8"])).toEqual(["stopped: it returned", "result: 204"]);
  expect(await emulate("upper", ["text:hello World"])).toEqual(["stopped: it returned", 'text: "HELLO WORLD"']);
  expect(await emulate("read_it", ["last"])).toEqual(["stopped: it returned", "result: 0"]);
  expect(await emulate("sum", ["1"])).toBe("it needs 8 arguments: a, b, c, d, e, f, g, h");
  expect(await emulate("divide", ["1.5", "2"])).toBe("the argument 1 cannot have a fraction");
});

emulatorTest("the functions of libc do the same as the real ones", async () => {
  // The bytes are what the same code gives on a Mac.
  const real = "0d040408010d01ff00ff0501040000006f6f6e652074776f207468652d2d2d006f6f666f75720021";
  const effects = await emulate("use_libc", ["zeros:56"]);
  expect(effects).toEqual(["stopped: it returned", `out: ${real.slice(0, 64)}`, "out+0x20: 0x210072756f666f6f"]);
});

emulatorTest("a write after an argument is told, also when it does not stop the function", async () => {
  // `use_libc` writes 40 bytes. The byte 38 is a zero. The memory of 38 has 10 bytes after it, and the one of 32 has none.
  expect(await emulate("use_libc", ["zeros:38"])).toContain("over the end: it wrote out+0x26, and out has 38 bytes");
  expect((await emulate("use_libc", ["zeros:32"]))[0]).toMatch(/^stopped: \w+ writes argument 1\+0x20, and it cannot$/);
  expect((await emulate("use_libc", ["zeros:16"]))[0]).toMatch(/^stopped: \w+ writes argument 1\+0x1\w, and it cannot$/);
});

emulatorTest("a function that uses memory in a wrong way stops there", async () => {
  expect(await emulate("read_it", ["0"])).toEqual(["stopped: it reads 0x0, and it cannot", expect.stringMatching(/^at: read_it/)]);
  expect(await emulate("fill", ["16"])).toEqual(["stopped: it returned", "result: 3", "last: 3"]);
  expect((await emulate("fill", ["17"]))[0]).toMatch(/^stopped: it writes 0x\w+000 \(malloc\), and it cannot$/);
  expect((await emulate("use_freed", []))[0]).toMatch(/^stopped: it reads 0x\w+ \(malloc\)/);
  expect((await emulate("free_twice", []))[0]).toMatch(/^stopped: free writes 0x\w+ \(malloc\)/);
  expect((await emulate("constant", []))[0]).toBe('stopped: strcpy writes "constant", and it cannot');
  expect((await emulate("divide", ["1", "0"]))[0]).toMatch(/^stopped: it divides by zero/);
});

emulatorTest("an import that gander does not know stops the function, unless the user gives its result", async () => {
  expect(await emulate("process", [])).toEqual(["stopped: it calls the import getpid", expect.stringMatching(/^at: process\+/)]);
  expect(await emulate("process", [], { results: { getpid: 41n } })).toEqual(["stopped: it returned", "result: 42", "last: 42"]);
});

emulatorTest("a function that never ends stops when the time ends", async () => {
  expect((await emulate("spin", [], { seconds: 0.1 }))[0]).toBe("stopped: it was stopped while it ran");
});

emulatorTest("going back gives the same states, also the ones before malloc and free", async () => {
  const emulation = await start("fill", ["5"]);
  if ("problem" in emulation) throw new Error(emulation.problem);
  const stateOf = async () => {
    const memory = await Promise.all(emulation.writable.map(({ address, bytes }) => emulation.target.read(emulation.toProgram(address), bytes.length)));
    return [...(await emulation.target.registers()).values(), ...memory.map((bytes) => bytes!)].map((bytes) => bytes.toHex()).join();
  };
  const stop = () => emulation.stop.kind; // it changes in each step
  const states = [await stateOf()];
  while (stop() === "step") {
    await emulation.step();
    states[emulation.steps] = await stateOf();
  }
  expect(stop()).toBe("returned");
  expect(states.length).toBeGreaterThan(30);
  for (const round of [1, 2]) {
    for (let i = emulation.steps - 1; i >= 0; i--) {
      await emulation.stepBack();
      expect(await stateOf()).toBe(states[i]!);
    }
    if (round === 1) while (stop() === "step") await emulation.step();
  }
  emulation.target.close();
});

emulatorTest("a step over a call waits for that call, and not for one inside it", async () => {
  const emulation = await start("depth", ["3"]);
  if ("problem" in emulation) throw new Error(emulation.problem);
  let steps: number;
  do {
    steps = emulation.steps;
    await emulation.stepOver();
  } while (emulation.steps === steps + 1);
  // The first call was more than one instruction.
  expect(integerOf((await emulation.target.registers()).get("rax")!)).toBe(2n);
  emulation.target.close();
});

test("arguments are separated by spaces that are not in quotes", () => {
  expect(splitArguments(' 5 "a b"  text:"c d"e "')).toEqual(["5", "text:a b", "text:c de", "text:"]);
});

emulatorTest("an instruction that cannot run changes nothing, and going back gives the one before it", async () => {
  const emulation = await start("read_it", ["0"]);
  if ("problem" in emulation) throw new Error(emulation.problem);
  const place = async () => (await emulation.target.registers()).get("rip")!.toHex();
  await emulation.run(20);
  const [steps, bad] = [emulation.steps, await place()];
  await emulation.step();
  expect([emulation.steps, await place()]).toEqual([steps, bad]);
  await emulation.stepBack();
  expect(await place()).not.toBe(bad);
  emulation.target.close();
});
