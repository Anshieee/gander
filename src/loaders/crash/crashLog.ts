import { type Frame, parseFrame } from "./frame.ts";

/** One list of calls, the last one first. A log can also have the one that freed the memory, and others. */
export interface Stack {
  /** What the log says about it, such as `WRITE of size 1 at 0x602000000018 thread T0`. */
  title: string;
  frames: readonly Frame[];
}

const MAX_LINE = 2000;
const MAX_TITLE = 400;

/** Reads the stacks in what ASan, Valgrind, gdb, systemd, glibc or the kernel of Linux writes about a crash. */
export function readCrashLog(text: string): Stack[] {
  const stacks: { title: string; frames: Frame[] }[] = [];
  let title: string[] = [];
  let last: Frame | null = null;
  let isApart = true; // something that is not a frame came after the last one
  for (const line of text.split("\n").map(cleanLine)) {
    const found = parseFrame(line);
    if (!found) {
      isApart = true;
      if (line === "") title = [];
      else if (/[a-z]/i.test(line)) title.push(line.replace(/^ERROR: /, ""));
      continue;
    }
    const { frame, about } = found;
    // `bt full` of gdb writes the variables between the frames, and only the number says that the stack goes on.
    const goesOn = last !== null && about === null && (frame.index === null ? !isApart : last.index !== null && frame.index > last.index);
    if (goesOn) stacks.at(-1)!.frames.push(frame);
    else stacks.push({ title: (about ?? title.join("; ")).slice(0, MAX_TITLE), frames: [frame] });
    title = [];
    last = frame;
    isApart = false;
  }
  return stacks;
}

/** Without what the terminal would obey, and without the number of the process that ASan and Valgrind write. */
const cleanLine = (line: string) => line.slice(0, MAX_LINE).replace(/\x1b\[[0-9;]*m/g, "").replace(/\p{Cc}/gu, " ").replace(/^\s*==\d+==/, "").trim();
