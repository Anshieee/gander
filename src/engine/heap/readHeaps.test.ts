import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { hex } from "../../shared/index.ts";
import { analyzeImage } from "../openImage.ts";
import { readHeaps } from "./readHeaps.ts";

const FOLDER = join(import.meta.dir, "../../../tests/fixtures/core");

/** The heaps of a core dump, and the blocks that the program printed before it crashed. */
async function open(name: string) {
  const bytes = Bun.gunzipSync(await Bun.file(join(FOLDER, `${name}.core.gz`)).bytes());
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const heaps = readHeaps(analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes));
  const printed = (await Bun.file(join(FOLDER, `${name}.txt`)).text()).trim().split("\n").map((line) => line.split(" ").slice(1).join(" "));
  const found = heaps.flatMap(({ blocks }) => blocks).map(({ address, size, state }) => `${hex(address)} ${size} ${state}`);
  return { heaps, printed, found };
}

test("the heaps of a core dump have the blocks that the program got from malloc", async () => {
  const { heaps, printed, found } = await open("heap");
  expect(heaps.map(({ kind }) => kind)).toEqual(["program", "thread", "mmap"]);
  // glibc took the start of the free one for the thread that came after.
  expect(printed.filter((block) => !found.includes(block))).toEqual([printed.find((block) => block.endsWith(" 2008 free"))!]);
  expect(heaps.flatMap(({ blocks }) => blocks.filter(({ problem }) => problem !== null))).toEqual([]);
});

test("a write over the end of a block breaks the next one, and the blocks after it are still there", async () => {
  const { heaps, printed, found } = await open("heap-broken");
  const [, , used, broken, after] = printed.map((block) => block.split(" ")[0]);
  const { blocks } = heaps[0]!;
  const index = blocks.findIndex(({ problem }) => problem !== null);
  expect(blocks.slice(index - 1, index + 1).map(({ address }) => hex(address))).toEqual([used!, broken!]);
  expect(blocks[index]).toMatchObject({ state: "broken", problem: "its size is 0x4141414141414141, which no block can have" });
  expect(found).toContain(`${after} 56 used`);
});
