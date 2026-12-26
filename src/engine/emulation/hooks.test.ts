import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { startEmulator } from "../../emulator/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { parseArgument } from "./argument.ts";
import { Emulation } from "./emulation.ts";
import { describeEmulation } from "./report.ts";

// Built from own-malloc.c.
const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/own-malloc")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const open = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
const at = (name: string) => open.names.find(name)[0]!;

const channel = startEmulator();
const isBuilt = !("problem" in channel);
if (isBuilt) channel.close();
const emulatorTest = test.skipIf(!isBuilt);

async function start(name: string, texts: readonly string[], results: Record<string, bigint> = {}): Promise<Emulation> {
  const given = texts.map((text) => {
    const argument = parseArgument(text, open.names);
    if ("problem" in argument) throw new Error(argument.problem);
    return argument;
  });
  const emulation = await Emulation.start(open, at(name), given, { results: new Map(Object.entries(results)) });
  if ("problem" in emulation) throw new Error(emulation.problem);
  return emulation;
}

async function emulate(name: string, texts: readonly string[], results?: Record<string, bigint>) {
  const emulation = await start(name, texts, results);
  await emulation.run(20);
  const { stopped, where, result } = await describeEmulation(open, at(name), emulation);
  emulation.target.close();
  return { stopped, where, result };
}

emulatorTest("the malloc of a static program is the one of gander, and the user can give its result", async () => {
  expect(await emulate("copy", ["text:hello"])).toEqual({ stopped: "it returned", where: null, result: expect.stringMatching(/^0x7f8\w+ \(malloc\) "hello"$/) });
  expect(await emulate("copy", ["text:hello"], { malloc: 0n })).toEqual({ stopped: "it returned", where: null, result: "0x0" });
  expect((await emulate("fill", ["17"])).stopped).toMatch(/^it writes 0x\w+ \(malloc\), right after the 16 bytes that malloc gave$/);
  expect(await emulate("free_twice", [])).toEqual({ stopped: expect.stringMatching(/^free gets 0x\w+ \(malloc\), which is free already$/), where: expect.stringMatching(/^free_twice\+/), result: null });
});

emulatorTest("the constructors of a static program run", async () => {
  expect(await emulate("how_many_starts", [])).toEqual({ stopped: "it returned", where: null, result: "1" });
});

emulatorTest("the user sees the real malloc when they emulate it", async () => {
  expect(await emulate("malloc", ["5"])).toEqual({ stopped: "it writes 0x0, and it cannot", where: expect.stringMatching(/^malloc\+/), result: null });
});

emulatorTest("a step goes over malloc, and going back gives the same places", async () => {
  const emulation = await start("fill", ["2"]);
  const place = async () => emulation.toImage(Buffer.from((await emulation.target.registers()).get("rip")!).readBigUInt64LE());
  const places = [await place()];
  while (emulation.stop.kind === "step") {
    await emulation.step();
    places[emulation.steps] = await place();
  }
  expect(emulation.stop.kind).toBe("returned");
  expect(places).not.toContain(at("malloc"));
  for (let i = emulation.steps - 1; i >= 0; i--) {
    await emulation.stepBack();
    expect(await place()).toBe(places[i]!);
  }
  emulation.target.close();
});

emulatorTest("a breakpoint at malloc stops there, and the function goes on after it", async () => {
  const emulation = await start("fill", ["2"]);
  await emulation.setBreakpoint(at("malloc"), true);
  await emulation.run(20);
  expect(emulation.stop.kind).toBe("breakpoint");
  await emulation.setBreakpoint(at("malloc"), false);
  await emulation.runTo(at("free"));
  expect(emulation.stop.kind).toBe("breakpoint");
  await emulation.run(20);
  expect(emulation.stop.kind).toBe("returned");
  emulation.target.close();
});
