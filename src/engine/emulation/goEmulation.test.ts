import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { startEmulator } from "../../emulator/index.ts";
import { type CallingConvention, loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { parseArgument } from "./argument.ts";
import { Emulation } from "./emulation.ts";
import { describeEmulation } from "./report.ts";

// Built from results.s, which takes its arguments where Go does.
const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/results.so")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const { image } = loaded;
const debug = await readDebugInfo(image, bytes);
const decoder = await openDecoder();

const channel = startEmulator();
const isBuilt = !("problem" in channel);
if (isBuilt) channel.close();
const emulatorTest = test.skipIf(!isBuilt);

/** The result of a function, or why there is none. */
async function emulate(name: string, texts: readonly string[], convention: CallingConvention = "goRegisters", newName = name) {
  const functions = debug.functions.map((entry) => (entry.name === name ? { ...entry, name: newName } : entry));
  const open = analyzeImage(decoder, { ...image, conventions: new Map(functions.map(({ ranges }) => [ranges[0]!.start, convention])) }, { ...debug, functions }, bytes);
  const { start } = functions.find((entry) => entry.name === newName)!.ranges[0]!;
  const given = texts.map((text) => {
    const argument = parseArgument(text, open.names);
    if ("problem" in argument) throw new Error(argument.problem);
    return argument;
  });
  const emulation = await Emulation.start(open, start, given);
  if ("problem" in emulation) return emulation.problem;
  await emulation.run(20);
  const effects = await describeEmulation(open, start, emulation);
  emulation.target.close();
  return effects.flatMap(({ what, value }) => (what === "stopped" || what === "result" ? [value] : []));
}

emulatorTest("a function of Go gets its arguments and its goroutine, and gives all its results", async () => {
  expect(await emulate("split", ["7"])).toEqual(["it returned", "half: 3, odd: true"]);
  expect(await emulate("next", ["-5"])).toEqual(["it returned", "r: -4"]);
  expect(await emulate("scale", ["1.5", "4"])).toEqual(["it returned", "6, m: 5"]);
  expect(await emulate("name", [])).toEqual(["it returned", 's: "hello", ok: true']);
  expect(await emulate("numbers", ["3"])).toEqual(["it returned", `${"0".repeat(64)}...`]);
});

emulatorTest("a function with the stack of old Go gives its result, and gets no arguments", async () => {
  expect(await emulate("answer", [], "goStack")).toEqual(["it returned", "42"]);
  expect(await emulate("split", ["7"], "goStack")).toBe("it takes arguments of Go on the stack, and gander cannot give them yet");
});

emulatorTest("a generic function of Go does not run without its dictionary", async () => {
  expect(await emulate("next", ["1"], "goRegisters", "next[go.shape.int]")).toBe("it is generic and takes a dictionary of its types, and gander cannot give one yet");
});
