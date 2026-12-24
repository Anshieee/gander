import { basename } from "node:path";
import { type Frame, readCrashLog, type SourceLine } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { readFunction } from "../listing/instructions.ts";
import type { OpenImage } from "../openImage.ts";
import { FrameFinder } from "./frameFinder.ts";

export interface CrashFrame {
  index: number;
  /** The instruction that failed, or the call that did not return. null: it is not in this file, or the log does not say enough. */
  at: Address | null;
  /** The name in the log. */
  name: string | null;
  /** The name of the file that has the code, when the log says it. */
  module: string | null;
  source: SourceLine | null;
}

export interface CrashStack { title: string; frames: readonly CrashFrame[] }

/** Finds the code of each frame of a crash log. `path`: the one of the image, because a log knows a file by its name. */
export function findCrash(open: OpenImage, path: string, log: string): CrashStack[] | { problem: string } {
  const stacks = readCrashLog(log);
  if (stacks.length === 0) return { problem: "there are no calls in the log that gander can read" };
  const all = stacks.flatMap(({ frames }) => frames);
  const finder = new FrameFinder(open, basename(path), all);
  const found = stacks.map(({ title, frames }) => ({
    title,
    frames: frames.map((frame, index): CrashFrame => {
      const place = finder.find(frame);
      const module = frame.module && basename(frame.module.path);
      // Only the first one stopped there. Any other one waits for a call.
      return { index: frame.index ?? index, at: place ? instructionOf(open, place, frame.index === 0) : finder.findByLine(frame), name: frame.name, module, source: frame.source };
    }),
  }));
  if (found.some(({ frames }) => frames.some(({ at }) => at !== null))) return found;
  const modules = [...new Set(all.flatMap(({ module }) => (module ? [basename(module.path)] : [])))];
  return { problem: `no call of the log is in ${basename(path)}${modules.length > 0 ? `. The log has ${modules.join(", ")}` : ""}` };
}

/** The instruction of a frame. Its address can be the one where a call returns, or, in ASan, the byte before that one. */
function instructionOf(open: OpenImage, at: Address, isExact: boolean): Address {
  const before = instructionAt(open, address(at - 1n));
  if (!isExact && before?.isCall && before.end === at) return before.start;
  return instructionAt(open, at)?.start ?? before?.start ?? at;
}

/** The instruction that has the byte at an address. */
function instructionAt({ code, functions }: OpenImage, at: Address) {
  const start = functions.startOf(at);
  if (start === null) return null;
  for (const piece of readFunction(code, functions.at(start)!)) {
    if (piece.kind === "gap") continue;
    const first = code.addressOf(piece.instruction.offset);
    const end = address(first + BigInt(piece.instruction.size));
    if (at >= first && at < end) return { start: first, end, isCall: piece.instruction.flow.kind === "call" };
  }
  return null;
}
