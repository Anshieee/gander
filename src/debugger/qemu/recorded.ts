/** Code that ran without a jump inside. Two of them can have the same bytes, because QEMU also starts one in the middle of another. */
export interface RecordedBlock { offset: number; size: number; times: number }

/** The code of one file that ran in any of the processes. */
export interface RecordedFile {
  path: string;
  /** With `head`, it says if another file is the same one. */
  size: number;
  /** The SHA-256 of the first `HEAD_SIZE` bytes. */
  head: string;
  blocks: RecordedBlock[];
}

/** RECORD_HEAD of recordBlocks.c. It has the headers of the file, and most times its build ID. */
export const HEAD_SIZE = 4096;
/** The number of its file, the offset, the size and the times. */
const BLOCK_SIZE = 32;

/** Reads what recordBlocks.c wrote. Each process can have the same file and the same block. */
export function readRecorded(files: string, blocks: Uint8Array): RecordedFile[] {
  const byNumber = new Map<string, RecordedFile>();
  for (const line of files.split("\n")) {
    const [, number, size, head, path] = /^(\w+) (\d+) (\w+) (.+)$/.exec(line) ?? [];
    if (number !== undefined && !byNumber.has(number)) byNumber.set(number, { path: path!, size: Number(size), head: head!, blocks: [] });
  }
  const view = new DataView(blocks.buffer, blocks.byteOffset, blocks.byteLength);
  const known = new Map<string, RecordedBlock>();
  for (let at = 0; at + BLOCK_SIZE <= blocks.length; at += BLOCK_SIZE) {
    const number = view.getBigUint64(at, true).toString(16);
    const [offset, size, times] = [8, 16, 24].map((part) => Number(view.getBigUint64(at + part, true)));
    const file = byNumber.get(number);
    if (!file || !times) continue; // QEMU translated it, and then the program did not get there
    const key = `${number} ${offset} ${size}`;
    const same = known.get(key);
    if (same) {
      same.times += times;
      continue;
    }
    const block = { offset: offset!, size: size!, times };
    known.set(key, block);
    file.blocks.push(block);
  }
  return [...byNumber.values()].filter(({ blocks }) => blocks.length > 0);
}
