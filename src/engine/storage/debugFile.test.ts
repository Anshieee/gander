import { afterAll, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type DebugInfo, type Image, loadImage, readDebugInfo, type SavedTables } from "../../loaders/index.ts";
import { fileOffset } from "../../shared/index.ts";
import { debugFile } from "./debugFile.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-debug-"));
afterAll(() => rm(folder, { recursive: true }));

const shapes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/elf/shapes.so")).bytes();
const loaded = loadImage(shapes);
if (loaded.kind !== "loaded") throw new Error(loaded.reason);
// Only large debug information is saved, so this one has 32 MB that nothing points to.
const PADDING = 2 ** 25;
const large = new Uint8Array(shapes.length + PADDING);
large.set(shapes);
const image: Image = { ...loaded.image, debugSections: [...loaded.image.debugSections, { name: ".debug_loclists", offset: fileOffset(BigInt(shapes.length)), size: BigInt(PADDING), compression: null }] };

const contents = ({ functions, globals, types, lines }: DebugInfo) => ({
  functions, globals, types: [...types.ids].map((id) => types.get(id)), lines: functions.map(({ ranges }) => lines.at(ranges[0]!.start)),
});

test("saved debug information gives the same, and only for the same reader and files", async () => {
  const file = debugFile(folder, "large");
  let [found, written] = [0, 0];
  const saved: SavedTables = {
    read(version) { const tables = file.read(version); if (tables) found++; return tables; },
    async write(version, tables) { await file.write(version, tables); written++; },
  };
  const fresh = await readDebugInfo(image, large, [], saved);
  expect([found, written]).toEqual([0, 1]);
  expect(contents(await readDebugInfo(image, large, [], saved))).toEqual(contents(fresh));
  expect([found, written]).toEqual([1, 1]);
  expect(contents(fresh).functions.length).toBeGreaterThan(0);

  await readDebugInfo(image, large, [shapes], saved); // as a .dwo file
  expect([found, written]).toEqual([1, 2]);
  expect(await readdir(folder)).toEqual(["large.debug"]);

  await readDebugInfo(loaded.image, shapes, [], saved); // small
  expect([found, written]).toEqual([1, 2]);
});

test("the answer comes also when it cannot be saved, with the reason", async () => {
  const { functions, diagnostics } = await readDebugInfo(image, large, [], debugFile(join(folder, "large.debug"), "inside a file"));
  expect(functions.length).toBeGreaterThan(0);
  expect(diagnostics.map(({ part }) => part)).toEqual(["cache"]);
});
