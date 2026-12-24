import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { type CallingConvention, loadImage, readDebugInfo } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import { analyzeImage } from "../openImage.ts";
import { CallPlaces } from "./callPlaces.ts";

test("a function of Go keeps no register for its caller but the one of the goroutine", async () => {
  const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/go.so")).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const debug = await readDebugInfo(loaded.image, bytes);
  const { start } = debug.functions.find(({ name }) => name === "run")!.ranges[0]!;
  const decoder = await openDecoder();
  const kept = (convention: CallingConvention | null) => {
    const open = analyzeImage(decoder, { ...loaded.image, conventions: new Map(convention ? [[start, convention]] : []) }, debug, bytes);
    const places = new CallPlaces(open, { read: () => new Uint8Array() } as never, { toRun: (at) => at, toFile: address, textOf: String });
    const call = { pc: start + 5n, isExact: false, registers: [], frameAddress: null, vectors: null };
    return ["rax", "rbx", "rdi", "r12", "r14", "rbp"].filter((register) => !places.isChangedByCalls(call, register));
  };
  expect(kept(null)).toEqual(["rbx", "r12", "r14", "rbp"]);
  expect(kept("goRegisters")).toEqual(["r14", "rbp"]);
});
