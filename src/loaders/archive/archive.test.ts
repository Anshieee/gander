import { expect, test } from "bun:test";
import { join } from "node:path";
import { isArchive, readArchive } from "./archive.ts";

const bytes = await Bun.file(join(import.meta.dir, "../../../tests/fixtures/library/libitems.a")).bytes();

test("an archive gives its files, also with a long name", () => {
  expect(isArchive(bytes)).toBe(true);
  expect([...readArchive(bytes)].map(({ name }) => name)).toEqual(["library.o", "a_name_that_is_long_for_an_archive.o"]);
});

test("BSD writes a long name before the file", () => {
  const header = `${"#1/8".padEnd(16)}${"0".padEnd(32)}${"11".padEnd(10)}\`\n`;
  const [file] = readArchive(new TextEncoder().encode(`!<arch>\n${header}long.o\0\0abc`));
  expect(file).toMatchObject({ name: "long.o", bytes: new TextEncoder().encode("abc") });
});

test("an archive that is damaged gives what is before", () => {
  expect([...readArchive(bytes.subarray(0, bytes.length >> 1))].length).toBeGreaterThan(0);
  const damaged = bytes.slice();
  damaged.fill(0, 8, 68);
  expect([...readArchive(damaged)]).toEqual([]);
  const endless = new TextEncoder().encode(`!<arch>\n${"/".padEnd(48)}${"-60".padEnd(10)}\`\n`);
  expect([...readArchive(endless)]).toEqual([]);
});
