import type { Connection } from "./connection.ts";

/** An answer has at most two letters for each byte, and must fit in a packet of gdbserver. */
const PART_SIZE = 0x2000;
/** Where the size is in what `fstat` gives, with the most significant byte first. */
const SIZE_OFFSET = 28;

/** Opens a file of the computer where the process is, and gives how gdbserver calls it. null: it cannot. */
export async function openFile(connection: Connection, path: string): Promise<string | null> {
  return /^F([0-9a-f]+)$/.exec(await connection.ask(`vFile:open:${Buffer.from(path).toString("hex")},0,0`))?.[1] ?? null;
}

/** Reads a file of the computer where the process is. null: gdbserver cannot. */
export async function readFile(connection: Connection, path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const file = await openFile(connection, path);
  if (file === null) return null;
  const about = dataOf(await connection.ask(`vFile:fstat:${file}`));
  const size = about && about.length >= SIZE_OFFSET + 8 ? Number(about.readBigUInt64BE(SIZE_OFFSET)) : 0;
  const answers: Promise<string>[] = [];
  for (let at = 0; at < size; at += PART_SIZE) answers.push(connection.ask(`vFile:pread:${file},${PART_SIZE.toString(16)},${at.toString(16)}`));
  const parts = (await Promise.all(answers)).map(dataOf);
  await connection.ask(`vFile:close:${file}`);
  const bytes = Buffer.concat(parts.filter((part) => part !== null));
  return size > 0 && bytes.length === size ? bytes : null;
}

/** null: it failed. */
export function dataOf(answer: string): Buffer | null {
  const start = answer.indexOf(";");
  return start < 0 ? null : Buffer.from(answer.slice(start + 1), "latin1");
}
