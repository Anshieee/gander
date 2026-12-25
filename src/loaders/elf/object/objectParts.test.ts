import { expect, test } from "bun:test";
import { join } from "node:path";
import { readArchive } from "../../archive/archive.ts";
import { readObjectParts } from "./objectParts.ts";

const archive = await Bun.file(join(import.meta.dir, "../../../../tests/fixtures/library/libitems.a")).bytes();
const [object] = readArchive(archive);

test("an object gives its functions, and where their relocations go", () => {
  const parts = readObjectParts(object!.bytes)!;
  const add = parts.find(({ names }) => names.some(({ name }) => name === "add_item"))!;
  expect(add).toMatchObject({ kind: "code", offset: 0, names: [{ name: "add_item", binding: "global" }] });
  expect(add.links.map(({ to }) => to)).toContainEqual({ kind: "name", name: "size_of_name" });
  expect(readObjectParts(archive)).toBeNull();
});

test("a function that says it is larger than its section ends with it", () => {
  const bytes = object!.bytes.slice();
  const view = new DataView(bytes.buffer);
  const sections = Array.from({ length: view.getUint16(0x3c, true) }, (_, i) => Number(view.getBigUint64(0x28, true)) + i * 64);
  const symbols = sections.find((at) => view.getUint32(at + 4, true) === 2)!;
  const [start, size] = [0x18, 0x20].map((field) => Number(view.getBigUint64(symbols + field, true))) as [number, number];
  for (let at = start; at < start + size; at += 24) view.setBigUint64(at + 16, 1n << 52n, true);
  for (const { bytes: code, links } of readObjectParts(bytes)!) {
    expect(code.length).toBeLessThan(bytes.length);
    for (const { at } of links) expect(at).toBeLessThan(code.length);
  }
});
