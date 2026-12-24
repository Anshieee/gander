import { basename } from "node:path";
import type { Module, SourceLine, Stack } from "../../loaders/index.ts";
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
  /** The file that has the code, when the log says it. */
  module: Module | null;
  source: SourceLine | null;
}

export interface CrashStack { title: string; frames: readonly CrashFrame[] }

/** Finds the code of each frame of a crash log or a core dump. `path`: the one of the image, because a log knows a file by its name. */
export function findCrash(open: OpenImage, path: string, stacks: readonly Stack[]): CrashStack[] | { problem: string } {
  if (stacks.length === 0) return { problem: "there are no calls in the log that gander can read" };
  const all = stacks.flatMap(({ frames }) => frames);
  const finder = new FrameFinder(open, basename(path), all);
  const found = stacks.map(({ title, frames }) => ({
    title,
    frames: frames.map((frame, index): CrashFrame => {
      const place = finder.find(frame);
      // In a log only the first one stopped there. Any other one waits for a call.
      return { index: frame.index ?? index, at: place ? instructionOf(open, place, frame.isExact ?? frame.index === 0) : finder.findByLine(frame), name: frame.name, module: frame.module, source: frame.source };
    }),
  }));
  if (found.some(({ frames }) => frames.some(({ at }) => at !== null))) return found;
  const modules = [...new Set(all.flatMap(({ module }) => (module ? [basename(module.path)] : [])))];
  return { problem: `no call of the log is in ${basename(path)}${modules.length > 0 ? `. The log has ${modules.join(", ")}` : ""}` };
}

/** The instruction of a frame. Its address can be the one where a call returns, or, in ASan, the byte before that one. */
export function instructionOf(open: OpenImage, at: Address, isExact: boolean): Address {
  const before = instructionAt(open, address(at - 1n));
  if (!isExact && before?.flow.kind === "call" && before.end === at) return before.start;
  return instructionAt(open, at)?.start ?? before?.start ?? at;
}

/** The function that the call before an address goes to. null: it is not a call, or only a register says where it goes. */
export function calledBefore(open: OpenImage, at: Address): Address | null {
  const call = instructionAt(open, address(at - 1n));
  return call?.end === at && call.flow.kind === "call" ? call.flow.to : null;
}

/** The instruction that has the byte at an address. */
function instructionAt({ code, functions }: OpenImage, at: Address) {
  const start = functions.startOf(at);
  if (start === null) return null;
  for (const piece of readFunction(code, functions.at(start)!)) {
    if (piece.kind !== "instruction") continue;
    const first = code.addressOf(piece.instruction.offset);
    const end = address(first + BigInt(piece.instruction.size));
    if (at >= first && at < end) return { start: first, end, flow: piece.instruction.flow };
  }
  return null;
}
