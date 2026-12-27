import { type Frame, parseFrame } from "./frame.ts";
import { readKernelLog } from "./kernelLog.ts";

/** One list of calls, the last one first. A log can also have the one that freed the memory, and others. */
export interface Stack {
  /** What the log says about it, such as `WRITE of size 1 at 0x602000000018 thread T0`. */
  title: string;
  frames: readonly Frame[];
}

const MAX_LINE = 2000;
const MAX_TITLE = 400;
/** gdb cuts its lines at the width of the terminal, and starts the next part with these spaces. */
const WRAPPED = /^ {4}(?=\S)/;
/** gdb writes the line of the source after a frame, such as `10  to[at] = 'x';`. */
const GDB_SOURCE = /^\d+ /;
const GDB_FRAME = /^#\d+ +\S.* \(/;
const HAS_PLACE = /\) (?:at .+:\d+|from \S.*)$/;
const SIGNAL_FRAME = /^#\d+ +<signal handler called>$/;

/** Reads the stacks in what ASan, Valgrind, gdb, systemd, glibc or the kernel of Linux writes about a crash. */
export function readCrashLog(text: string): Stack[] {
  const stacks: { title: string; frames: Frame[] }[] = [];
  let title: string[] = [];
  let last: Frame | null = null;
  let isApart = true; // something that is not a frame came after the last one
  let isAfterSignal = false; // the frame before is the one that Linux adds to run a signal handler
  const lines = joinWrapped(text.split("\n")).map(cleanLine);
  for (const line of lines) {
    const found = parseFrame(line);
    if (!found) {
      isApart = true;
      if (line === "") title = [];
      else if (/[a-z]/i.test(line) && !GDB_SOURCE.test(line)) title.push(line.replace(/^ERROR: /, ""));
      continue;
    }
    const { about } = found;
    const frame = isAfterSignal ? { ...found.frame, isExact: true } : found.frame;
    // `bt full` of gdb writes the variables between the frames, and only the number says that the stack goes on.
    const goesOn = last !== null && about === null && (frame.index === null ? !isApart : last.index !== null && frame.index > last.index);
    if (goesOn) stacks.at(-1)!.frames.push(frame);
    else stacks.push({ title: (about ?? title.join("; ")).slice(0, MAX_TITLE), frames: [frame] });
    title = [];
    last = frame;
    isApart = false;
    isAfterSignal = SIGNAL_FRAME.test(line);
  }
  return [...dedupeCurrentFrame(stacks), ...readKernelLog(lines)];
}

const isThreadTitle = (title: string) => /^Thread\b/.test(title);

/** gdb writes the current frame when it opens the core dump, and again in its thread; the two stacks are the same. */
function dedupeCurrentFrame(stacks: Stack[]): Stack[] {
  const drop = new Set<number>();
  for (let i = 0; i < stacks.length; i++) {
    if (drop.has(i)) continue;
    const a = stacks[i]!;
    if (isThreadTitle(a.title) || a.frames.length === 0 || a.frames[0]?.index !== 0) continue;
    for (let j = i + 1; j < stacks.length; j++) {
      if (drop.has(j)) continue;
      const b = stacks[j]!;
      if (b.frames.length <= a.frames.length || !isPrefix(a.frames, b.frames)) continue;
      stacks[j] = { title: mergeTitle(a.title, b.title), frames: b.frames };
      drop.add(i);
      break;
    }
  }
  return stacks.filter((_, i) => !drop.has(i));
}

function isPrefix(a: readonly Frame[], b: readonly Frame[]): boolean {
  return a.every((frame, i) => sameFrame(frame, b[i]!));
}

function sameFrame(a: Frame, b: Frame): boolean {
  return a.index === b.index && a.pc === b.pc && a.name === b.name && a.nameOffset === b.nameOffset && a.isExact === b.isExact
    && a.source?.file === b.source?.file && a.source?.line === b.source?.line
    && a.module?.path === b.module?.path && a.module?.buildId === b.module?.buildId
    && a.module?.offset?.from === b.module?.offset?.from && a.module?.offset?.value === b.module?.offset?.value;
}

/** Keeps the place and the thread of the crash, when the other title is only the place. */
function mergeTitle(place: string, thread: string): string {
  if (!place || place === thread) return thread;
  if (!thread) return place;
  if (thread.startsWith(place)) return thread;
  if (place.startsWith(thread)) return place;
  return isThreadTitle(thread) ? `${place}; ${thread}` : thread;
}

/** Puts together the frames of gdb that take several lines. A frame is whole when its parentheses are, and has its place at the end. */
function joinWrapped(lines: readonly string[]): string[] {
  const joined: string[] = [];
  let frame: string | null = null; // the last line, when the next one can be a part of it
  for (const line of lines) {
    if (frame !== null && WRAPPED.test(line) && frame.length < MAX_LINE) joined[joined.length - 1] = frame = `${frame.trimEnd()} ${line.trim()}`;
    else joined.push(frame = line);
    if (!GDB_FRAME.test(frame) || HAS_PLACE.test(frame)) frame = null;
  }
  return joined;
}

/** Without what the terminal would obey, and without the number of the process that ASan and Valgrind write. */
const cleanLine = (line: string) => line.slice(0, MAX_LINE).replace(/\x1b\[[0-9;]*m/g, "").replace(/\p{Cc}/gu, " ").replace(/^\s*==\d+==/, "").trim();
