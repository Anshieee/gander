import type { SourceLine } from "../debug/lineTable.ts";

/** What a log says about one call of a stack. Each program writes only some of it. */
export interface Frame {
  /** The number of the frame, or its place among others. null: the log has no numbers. */
  index: number | null;
  /** Where the code was in the memory of the process. */
  pc: bigint | null;
  /** The function, as the log writes it. */
  name: string | null;
  /** The instruction at `pc` did not run yet. In the others, `pc` is after a call. null: the log does not say it. */
  isExact: boolean | null;
  /** How far the code is from the start of `name`. */
  nameOffset: bigint | null;
  module: Module | null;
  source: SourceLine | null;
}

/** The file that has the code. */
export interface Module {
  path: string;
  /** From the first address of the file in memory, or, for the kernel, from the start of the file on the disk. */
  offset: { from: "memory" | "disk" | "mapping"; value: bigint } | null;
  buildId: string | null;
}

/** `about`: what the same line says about the crash. */
interface Found { frame: Frame; about: string | null }

const NOTHING: Frame = { index: null, pc: null, isExact: null, name: null, nameOffset: null, module: null, source: null };
const number = (digits: string | undefined) => (digits === undefined ? null : BigInt(`0x${digits}`));

/** null: the line is not a frame. */
export function parseFrame(line: string): Found | null {
  const frame = parseNumbered(line) ?? parseValgrind(line) ?? parseGlibc(line);
  return frame ? { frame, about: null } : parseKernel(line);
}

/** `#1 0x5555 in put /w/crash.c:10:43` of ASan, `#1 put /w/crash.c:10 (crash+0x120d)` of the other sanitizers, `#1 put (to=0x0) at crash.c:10` of gdb and `#1 0x5555 put (crash + 0x120d)` of systemd. */
function parseNumbered(line: string): Frame | null {
  const [, index, pc, text] = /^#(\d{1,6})\s+(?:0x([0-9a-f]{1,16})\s+)?(?:in\s+)?(.*)$/.exec(line) ?? [];
  if (index === undefined) return null;
  const [, buildId = null] = /\(BuildId: ([0-9a-f]+)\)$/.exec(text!) ?? [];
  const rest = text!.replace(/\s*\(BuildId: [0-9a-f]+\)$/, "");
  return { ...NOTHING, index: Number(index), pc: number(pc), ...parsePlace(rest, buildId) };
}

/** The function and where it is. */
function parsePlace(text: string, buildId: string | null): Partial<Frame> {
  const inModule = /^(.*?)\s*\(([^()]+?) ?\+ ?0x([0-9a-f]{1,16})\)$/.exec(text);
  if (inModule) return { ...parseSource(inModule[1]!), module: { path: inModule[2]!, offset: { from: "memory", value: number(inModule[3])! }, buildId } };
  const from = /^(.*?) \(.*\) from (.+)$/.exec(text);
  if (from) return { name: nameOf(from[1]!), module: { path: from[2]!, offset: null, buildId } };
  const source = /^(.*?) \(.*\) at (.+):(\d{1,9})$/.exec(text);
  if (source) return { name: nameOf(source[1]!), source: { file: source[2]!, line: Number(source[3]) } };
  const { name, source: after } = parseSource(text);
  return after ? { name, source: after } : { name: nameOf(text.replace(/ \(.*\)$/, "")) };
}

/** `put /w/crash.c:10:43`, or only the name. */
function parseSource(text: string): Pick<Frame, "name" | "source"> {
  const [, name, file, line] = /^(.+) (\S+?):(\d{1,9})(?::\d+)?$/.exec(text) ?? [];
  return name === undefined ? { name: nameOf(text), source: null } : { name: nameOf(name), source: { file: file!, line: Number(line) } };
}

/** `at 0x10920D: put (crash.c:10)`, and then `by` for the callers. */
function parseValgrind(line: string): Frame | null {
  const [, how, pc, name, place] = /^(at|by) 0x([0-9A-F]{1,16}): (.+?)(?: \(([^()]*)\))?$/.exec(line) ?? [];
  if (how === undefined) return null;
  const [, path] = /^in (.+)$/.exec(place ?? "") ?? [];
  const [, file, lineNumber] = /^(.+):(\d{1,9})$/.exec(place ?? "") ?? [];
  return {
    ...NOTHING, index: how === "at" ? 0 : null, pc: number(pc), name: nameOf(name!),
    module: path === undefined ? null : { path, offset: null, buildId: null },
    source: file === undefined ? null : { file, line: Number(lineNumber) },
  };
}

/** `./crash(put+0x3)[0x55555555520d]`, `./crash(+0x11f4)[0x5555555551f4]` and `./crash[0x4011e1]`. */
function parseGlibc(line: string): Frame | null {
  const [, path, name, offset, pc] = /^([^\s()[\]]+)(?:\(([^()+]*)(?:\+0x([0-9a-f]{1,16}))?\))? ?\[0x([0-9a-f]{1,16})\]$/.exec(line) ?? [];
  if (path === undefined) return null;
  const value = number(offset);
  return {
    ...NOTHING, pc: number(pc), name: nameOf(name ?? ""), nameOffset: name ? value : null,
    module: { path, offset: name || value === null ? null : { from: "memory", value }, buildId: null },
  };
}

/** `crash[63]: segfault at 8 ip 000055555555520d sp 00007ffe error 6 in crash[120d,555555555000+1000]`. Before Linux 6.10 there is only one number before the `+`. */
function parseKernel(line: string): Found | null {
  const [, before, ip, path, onDisk, start] = /^(.*?) ip[ :]([0-9a-f]{1,16}) .* in (.+)\[(?:([0-9a-f]{1,16}),)?([0-9a-f]{1,16})\+[0-9a-f]{1,16}\]/.exec(line) ?? [];
  if (before === undefined) return null;
  const pc = number(ip)!;
  const offset = onDisk === undefined ? { from: "mapping" as const, value: pc - number(start)! } : { from: "disk" as const, value: number(onDisk)! };
  const [, address] = /segfault at ([0-9a-f]+)$/.exec(before) ?? [];
  const [, bits] = / error[ :]([0-9a-f]+) /.exec(line) ?? [];
  const about = address === undefined || bits === undefined ? before.replace(/^.*\]:? /, "") : `it ${howOf(parseInt(bits, 16))} 0x${address}, and it cannot`;
  return { frame: { ...NOTHING, index: 0, pc, module: { path: path!, offset, buildId: null } }, about };
}

/** The bits of the error of a page fault on x86. */
const howOf = (error: number) => (error & 16 ? "jumps to" : error & 2 ? "writes" : "reads");

/** The names that mean that the program does not know it. */
const nameOf = (text: string): string | null => (/^(|\?+|n\/a|\((?!anonymous).*|<.*)$/.test(text.trim()) ? null : text.trim());
