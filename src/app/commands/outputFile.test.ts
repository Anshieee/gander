import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OutputFile } from "./outputFile.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(folder, { recursive: true }));

test("the file has all the pieces in place of what it had, and nothing changes before the first one", async () => {
  const path = join(folder, "out");
  await Bun.write(path, "something old and long");
  const file = new OutputFile(path);
  expect(await Bun.file(path).text()).toBe("something old and long");
  for (const piece of [[0, 255], [13, 10]]) file.add(new Uint8Array(piece));
  expect(file.close()).toBe(4);
  expect([...(await Bun.file(path).bytes())]).toEqual([0, 255, 13, 10]);
});

test("a program that wrote nothing leaves an empty file, and an error waits until the end", async () => {
  const path = join(folder, "empty");
  expect(new OutputFile(path).close()).toBe(0);
  expect(await Bun.file(path).exists()).toBe(true);
  const nowhere = new OutputFile(join(folder, "missing/out"));
  nowhere.add(new Uint8Array(3));
  expect(() => nowhere.close()).toThrow("no such file or directory");
});
