import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { describeValues } from "./describeValues.ts";

// Built from throws.cpp.
const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/throws.so")).bytes();
const loaded = loadImage(bytes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
const open = analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);

/** What the code after an exception uses, and how many bytes it has on the stack. */
function afterException(name: string): { operands: string[]; depth: number | undefined } {
  const entry = open.functions.at(open.names.find(name)[0]!)!;
  if (entry.kind !== "code") throw new Error(`${name} has no code`);
  const { meanings, depths } = describeValues(open, entry);
  const pad = entry.guarded[0]!.landingPad;
  return { operands: [...meanings].flatMap(([at, { operand }]) => (at >= pad && operand !== null ? [operand] : [])), depth: depths.get(pad) };
}

test("the code after an exception has the registers and the stack of the call", () => {
  // The two last arguments of `risky` are on the stack, and the exception takes them away.
  expect(afterException("catches")).toEqual({ operands: ["info->ai_family"], depth: 24 });
  expect(afterException("destroys")).toEqual({ operands: ["guard.info"], depth: 24 });
});
