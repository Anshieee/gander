import { basename } from "node:path";
import { Item } from "../output.ts";

/** How many bytes of an answer the text shows. JSON has all. */
const SHOWN = 1024;
const WIDTH = 16;

/** What a server said after one file of --send: a text as it is, and other bytes as a hex dump. */
export function answerItem({ port, file, bytes }: { port: number; file: string; bytes: Uint8Array }): Item {
  const isReadable = isText(bytes);
  let end = Math.min(SHOWN, bytes.length);
  while (isReadable && end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end--; // not in the middle of a letter
  const lines = isReadable ? new TextDecoder().decode(bytes.subarray(0, end)).trimEnd().split(/\r?\n/) : dumpLines(bytes);
  const more = bytes.length > end ? [`(${bytes.length - end} more bytes. --json has all)`] : [];
  return new Item({ port, file, size: bytes.length, bytes: bytes.toHex() }, [`${port}, after ${basename(file)}: ${bytes.length} bytes`, ...[...lines, ...more].map((line) => `    ${line}`)].join("\n"));
}

function isText(bytes: Uint8Array): boolean {
  try {
    return !/[^\P{Cc}\n\r\t]/u.test(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return false;
  }
}

/** Rows that are the same as the one before are one line. */
function dumpLines(bytes: Uint8Array): string[] {
  const rows = Array.from({ length: Math.ceil(Math.min(bytes.length, SHOWN) / WIDTH) }, (_, i) => bytes.subarray(i * WIDTH, Math.min((i + 1) * WIDTH, SHOWN)));
  const lines: string[] = [];
  let same = 0;
  rows.forEach((row, i) => {
    same = i > 0 && row.toHex() === rows[i - 1]!.toHex() ? same + 1 : 0;
    if (same > 1) lines.pop();
    if (same > 0) lines.push(`(${same * WIDTH} more bytes as in the row before)`);
    else lines.push(`${(i * WIDTH).toString(16).padStart(4, "0")}  ${row.toHex().replace(/(..)(?=.)/g, "$1 ").padEnd(WIDTH * 3 - 1)}  ${Buffer.from(row).toString("latin1").replace(/[^ -~]/g, ".")}`);
  });
  return lines;
}
