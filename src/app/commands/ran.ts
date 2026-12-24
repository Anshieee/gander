import { basename } from "node:path";
import { codePlaceText, findRan, findRecorded, type OpenImage, Ran, type RanFunction, readRecording } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import type { CodeCommand } from "./command.ts";
import type { Row } from "../output.ts";

/** How many letters of a call the text has. The arguments can have a whole file. */
const MAX_CALL = 200;

export const ranCommands: Record<string, CodeCommand> = {
  ran: {
    needs: "code",
    summary: "The functions that ran in a recording of run --record. With two recordings, only what is not the same",
    args: "<recording> [recording]",
    run: async (opened, paths, _author, { path }) => {
      if (paths.length < 1 || paths.length > 2) return { problem: "say which recording, or which two to compare. gander run --record makes them" };
      const bytes = await Bun.file(path).bytes();
      const recordings: Ran[] = [];
      for (const each of paths) {
        const recording = await readRecording(each);
        if ("problem" in recording) return recording;
        const file = await findRecorded(recording, bytes);
        if (file === null) return { problem: `${each} has no code of this file. It has ${recording.files.map(({ path }) => basename(path)).join(", ")}` };
        recordings.push(new Ran(opened.image.mappings, file.blocks));
      }
      const all = findRan(opened, recordings);
      return recordings.length === 1 ? all.map((ran) => describe(opened, ran)) : compare(opened, all, paths);
    },
  },
  syscalls: {
    needs: "code",
    summary: "The system calls in a recording of run --record, with what each one gave back: the files, the network and the other processes",
    args: "<recording>",
    run: async (_opened, [recording], _author, { path }) => {
      if (recording === undefined) return { problem: "say which recording. gander run --record makes them" };
      const read = await readRecording(recording);
      if ("problem" in read) return read;
      if ((await findRecorded(read, await Bun.file(path).bytes())) === null) return { problem: `${recording} is not of this file` };
      const rows: Row[] = read.calls.map(({ process, thread, text, result }) => ({ process, thread, call: text.length > MAX_CALL ? `${text.slice(0, MAX_CALL)}...` : text, result }));
      return read.lostCalls === 0 ? rows : [...rows, { process: null, thread: null, call: `(${read.lostCalls} more did not fit in the recording)`, result: null }];
    },
  },
};

/** `times`: how many times the function started. `blocks`: how much of it ran. */
function describe({ names }: OpenImage, { function: { address }, blocks }: RanFunction): Row {
  return {
    address: hex(address),
    name: names.ofFunction(address),
    times: blocks.find(({ block }) => block.first === address)?.times[0] ?? 0,
    blocks: `${blocks.filter(({ times }) => times[0]! > 0).length} of ${blocks.length}`,
  };
}

/** First the code that ran in only one of them, and then one place of each function that ran another number of times. */
function compare(opened: OpenImage, all: readonly RanFunction[], paths: readonly string[]): Row[] {
  const only: Row[][] = [[], []];
  const counts: Row[] = [];
  for (const { function: { address }, blocks } of all) {
    const row = (difference: string, at: typeof address, [first, second]: readonly number[]): Row => ({ difference, address: hex(at), where: codePlaceText(opened, at), first: first!, second: second! });
    const isIn = [0, 1].map((side) => blocks.some(({ times }) => times[side]! > 0));
    if (!isIn[0] || !isIn[1]) {
      const side = isIn[0] ? 0 : 1;
      only[side]!.push(row(`function only in ${paths[side]}`, address, blocks[0]!.times));
      continue;
    }
    for (const side of [0, 1]) for (const { block, times } of blocks) if (times[side]! > 0 && times[1 - side] === 0) only[side]!.push(row(`block only in ${paths[side]}`, block.first, times));
    const distance = ({ times: [first, second] }: RanFunction["blocks"][number]) => Math.abs(first! - second!);
    const most = blocks.filter(({ times }) => times.every((each) => each > 0)).sort((a, b) => distance(b) - distance(a))[0];
    if (most && distance(most) > 0) counts.push(row("other number of times", most.block.first, most.times));
  }
  return [...only.flat(), ...counts];
}
