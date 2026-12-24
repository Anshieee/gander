import type { Connection } from "./connection.ts";

/** An answer has at most two letters for each byte, and must fit in a packet of gdbserver. */
const PART_SIZE = 0x2000;
/** How much to ask for at the same time when nobody knows where the file ends. */
const UNKNOWN_STEP = 32 * PART_SIZE;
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
  const size = about && about.length >= SIZE_OFFSET + 8 ? Number(about.readBigUInt64BE(SIZE_OFFSET)) : null;
  const bytes = await (size === null ? readUntilEnd(connection, file) : readParts(connection, file, 0, size));
  await connection.ask(`vFile:close:${file}`);
  return bytes.length > 0 && bytes.length === (size ?? bytes.length) ? bytes : null;
}

/** Asks for all the parts at the same time, because each trip through a network can take long. */
async function readParts(connection: Connection, file: string, from: number, to: number): Promise<Buffer<ArrayBuffer>> {
  const answers: Promise<string>[] = [];
  for (let at = from; at < to; at += PART_SIZE) answers.push(connection.ask(`vFile:pread:${file},${PART_SIZE.toString(16)},${at.toString(16)}`));
  return Buffer.concat((await Promise.all(answers)).map(dataOf).filter((part) => part !== null));
}

/** For a target that does not say the size of a file. */
async function readUntilEnd(connection: Connection, file: string): Promise<Buffer<ArrayBuffer>> {
  const pieces: Buffer[] = [];
  for (let at = 0; ; at += UNKNOWN_STEP) {
    const piece = await readParts(connection, file, at, at + UNKNOWN_STEP);
    pieces.push(piece);
    if (piece.length < UNKNOWN_STEP) return Buffer.concat(pieces);
  }
}

/** null: it failed. */
export function dataOf(answer: string): Buffer | null {
  const start = answer.indexOf(";");
  return start < 0 ? null : Buffer.from(answer.slice(start + 1), "latin1");
}
