import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage } from "../../loaders/index.ts";
import { hex } from "../../shared/index.ts";
import { type OpenImage, openImage } from "../openImage.ts";
import { createListing } from "./listing.ts";

const decoder = await openDecoder();
const hello = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/hello")).bytes();

function open(bytes: Uint8Array): OpenImage | null {
  const result = loadImage(bytes);
  return result.kind === "loaded" ? openImage(decoder, result.image, bytes) : null;
}

test("the listing of main names what each instruction points to", () => {
  const opened = open(hello)!;
  const main = opened.functions.find(({ address }) => address === 0x1001690n);
  if (main?.kind !== "code") throw new Error("main was not found");
  const references = createListing(opened, main).flatMap((row) => (row.kind === "instruction" && row.reference ? [row.reference] : []));
  expect(references.map((reference) => {
    if (reference.kind === "import") return reference.import.name;
    if (reference.kind === "string") return reference.text;
    return reference.kind === "address" ? hex(reference.address) : reference.name;
  })).toEqual(["missing", "0x10016af", "missing", "stderr", "sub_1001700", "%d\n", "fprintf", "strtol"]);
});

test("damaged files never throw or hang", () => {
  let seed = 1;
  const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
  for (let run = 0; run < 1000; run++) {
    const bytes = hello.slice();
    // Half of the runs damage only the code.
    const [from, size] = run % 2 ? [0x660, 288] : [64, hello.length - 64];
    for (let i = 0; i < 8; i++) bytes[from + random(size)] = random(256);
    const opened = open(bytes);
    for (const entry of opened?.functions ?? []) if (entry.kind === "code") createListing(opened!, entry);
  }
});
