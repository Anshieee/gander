import { expect, test } from "bun:test";
import { readRecorded } from "./recorded.ts";

test("the same block of two processes is one, and one that never ran is left out", () => {
  const block = (...parts: number[]) => Buffer.concat(parts.map((part) => { const bytes = Buffer.alloc(8); bytes.writeBigUInt64LE(BigInt(part)); return bytes; }));
  const files = "a 100 beef /x/my program\nb 5 cafe /lib/libc.so.6\na 100 beef /x/my program\n";
  const blocks = Buffer.concat([block(0xa, 16, 4, 2), block(0xb, 32, 8, 0), block(0xa, 16, 4, 3), block(0xa, 16, 9, 1)]);
  expect(readRecorded(files, blocks)).toEqual([
    { path: "/x/my program", size: 100, head: "beef", blocks: [{ offset: 16, size: 4, times: 5 }, { offset: 16, size: 9, times: 1 }] },
  ]);
});
