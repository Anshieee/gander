import { HEAD_SIZE, type RecordedFile } from "../../debugger/index.ts";
import { hashOf } from "../storage/hash.ts";

const VERSION = 1;

interface Written { gander: "recording"; version: number; files: { path: string; size: number; head: string; blocks: [offset: number, size: number, times: number][] }[] }

/** What a program did in one run, for questions after it. */
export interface Recording { files: RecordedFile[] }

export async function writeRecording(path: string, { files }: Recording): Promise<void> {
  const written: Written = { gander: "recording", version: VERSION, files: files.map(({ blocks, ...file }) => ({ ...file, blocks: blocks.map(({ offset, size, times }) => [offset, size, times]) })) };
  await Bun.write(path, `${JSON.stringify(written)}\n`);
}

const START = `{"gander":"recording",`;

export const isRecording = async (path: string) => (await Bun.file(path).slice(0, START.length).text()) === START;

export async function readRecording(path: string): Promise<Recording | { problem: string }> {
  const file = Bun.file(path);
  if (!(await file.exists())) return { problem: `there is no file ${path}` };
  if (!(await isRecording(path))) return { problem: `${path} is not a recording of gander run --record` };
  const read: Written = await file.json();
  if (read.version !== VERSION) return { problem: `${path} is from another version of gander. Record it again` };
  return { files: read.files.map(({ blocks, ...file }) => ({ ...file, blocks: blocks.map(([offset, size, times]) => ({ offset, size, times })) })) };
}

/** What a recording has of a file, which can have another name or be in another folder. */
export async function findRecorded({ files }: Recording, bytes: Uint8Array<ArrayBuffer>): Promise<RecordedFile | null> {
  const head = await hashOf(bytes.slice(0, HEAD_SIZE));
  return files.find((file) => file.size === bytes.length && file.head === head) ?? null;
}
