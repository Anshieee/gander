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

/** One system call. */
export interface RecordedCall {
  /** The numbers of the system. The first thread of a process has the same one. */
  process: number;
  thread: number;
  /** As strace writes it, such as `close(3)`. */
  text: string;
  /** Such as `-1 errno=2 (No such file or directory)`. null: it did not come back, for example because it ended the program. */
  result: string | null;
}

/** What all the processes of a program did. */
export interface Recorded {
  files: RecordedFile[];
  /** In the order in which they started. */
  calls: RecordedCall[];
  /** How many more there were when the recording was full. */
  lostCalls: number;
}

/** RECORD_HEAD of our QEMU. It has the headers of the file, and most times its build ID. */
export const HEAD_SIZE = 4096;
/** The number of its file, the offset, the size and the times. The first place has the number of calls instead, in its second part. */
const BLOCK_SIZE = 32;

/** Reads the three files that our QEMU wrote. */
export function readRecorded(files: string, blocks: Uint8Array, calls: string): Recorded {
  const all = blocks.length < BLOCK_SIZE ? 0 : Number(new DataView(blocks.buffer, blocks.byteOffset).getBigUint64(8, true));
  const read = readCalls(calls);
  return { files: readFiles(files, blocks.subarray(BLOCK_SIZE)), calls: read, lostCalls: all - read.length };
}

function readCalls(text: string): RecordedCall[] {
  const calls = new Map<number, RecordedCall>();
  for (const line of text.split("\n")) {
    const [, start, process, thread, call] = /^(\d+) start (\d+) (\d+) (.+)$/.exec(line) ?? [];
    if (start !== undefined) calls.set(Number(start), { process: Number(process), thread: Number(thread), text: call!.trimEnd(), result: null });
    const [, end, result] = /^(\d+) end\s+= (.+)$/.exec(line) ?? [];
    const ended = calls.get(Number(end));
    if (ended) ended.result = result!.trim();
  }
  return [...calls].sort(([a], [b]) => a - b).map(([, call]) => call);
}

/** Each process can have the same file and the same block. */
function readFiles(files: string, blocks: Uint8Array): RecordedFile[] {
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
