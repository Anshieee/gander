import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { hex } from "../../shared/index.ts";
import { type OpenImage, openImage } from "../openImage.ts";
import { createListing } from "./listing.ts";

const decoder = await openDecoder();
const fixture = (name: string) => Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf", name)).bytes();
const hello = await fixture("hello");

async function open(bytes: Uint8Array): Promise<OpenImage | null> {
  const result = loadImage(bytes);
  return result.kind === "loaded" ? openImage(decoder, result.image, await readDebugInfo(result.image, bytes), bytes) : null;
}

test("the listing of main names what each instruction points to", async () => {
  const opened = (await open(hello))!;
  const main = opened.functions.find(({ address }) => address === 0x1001690n);
  if (main?.kind !== "code") throw new Error("main was not found");
  const references = createListing(opened, main).flatMap((row) => (row.kind === "instruction" && row.reference ? [row.reference] : []));
  expect(references.map((reference) => {
    if (reference.kind === "import") return reference.import.name;
    if (reference.kind === "string") return reference.text;
    if (reference.kind === "switch") return "switch";
    return reference.kind === "address" ? hex(reference.address) : reference.name;
  })).toEqual(["missing", "0x10016af", "missing", "stderr", "sub_1001700", "%d\n", "fprintf", "strtol"]);
});

test("damaged files never throw or hang", async () => {
  const switches = await fixture("switches.so");
  let seed = 1;
  const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
  for (let run = 0; run < 1000; run++) {
    const bytes = (run % 4 < 2 ? hello : switches).slice();
    // Half of the runs damage only the code, or the tables of the switches and of the exceptions.
    const [from, size] = run % 2 === 0 ? [64, bytes.length - 64] : run % 4 === 1 ? [0x660, 288] : [0x4a8, 0x178];
    for (let i = 0; i < 8; i++) bytes[from + random(size)] = random(256);
    const opened = await open(bytes);
    for (const entry of opened?.functions ?? []) if (entry.kind === "code") createListing(opened!, entry);
  }
});
