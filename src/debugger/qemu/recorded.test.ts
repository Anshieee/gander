import { expect, test } from "bun:test";
import { readRecorded } from "./recorded.ts";

test("the same block of two processes is one, and one that never ran is left out", () => {
  const block = (...parts: number[]) => Buffer.concat(parts.map((part) => { const bytes = Buffer.alloc(8); bytes.writeBigUInt64LE(BigInt(part)); return bytes; }));
  const files = "a 100 beef /x/my program\nb 5 cafe /lib/libc.so.6\na 100 beef /x/my program\n";
  const blocks = Buffer.concat([block(4, 3, 0, 0), block(0xa, 16, 4, 2), block(0xb, 32, 8, 0), block(0xa, 16, 4, 3), block(0xa, 16, 9, 1)]);
  expect(readRecorded(files, blocks, "").files).toEqual([
    { path: "/x/my program", size: 100, head: "beef", blocks: [{ offset: 16, size: 4, times: 5 }, { offset: 16, size: 9, times: 1 }] },
  ]);
});

test("a call has what it gave back, also when another thread was faster, and one that never ended has nothing", () => {
  const head = Buffer.alloc(32);
  head.writeBigUInt64LE(5n, 8);
  const calls = ["1 start 7 7 read(0,0x10,4)", "2 start 7 8 close(3)", "2 end  = 0", "3 start 7 7 exit_group(0)", "1 end  = 2 (\"a\\n\")", ""].join("\n");
  expect(readRecorded("", head, calls)).toEqual({
    files: [], lostCalls: 2, calls: [
      { process: 7, thread: 7, text: "read(0,0x10,4)", result: '2 ("a\\n")' },
      { process: 7, thread: 8, text: "close(3)", result: "0" },
      { process: 7, thread: 7, text: "exit_group(0)", result: null },
    ],
  });
});
