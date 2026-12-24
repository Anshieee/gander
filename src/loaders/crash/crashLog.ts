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
  return [...stacks, ...readKernelLog(lines)];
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
