import { basename } from "node:path";
import type { QemuProgram } from "../../debugger/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { FindFile } from "../crash/core/moduleFiles.ts";
import type { OpenImage } from "../openImage.ts";
import type { Location } from "../project/linkScope.ts";
import type { RunView } from "../run/run.ts";
import type { Condition } from "./condition.ts";
import { DebugSession } from "./debugSession.ts";
import type { LibraryStore } from "./libraryStore.ts";

/** A moment when the program did not run. */
export interface ProgramStop {
  stopped: string;
  /** The address in the open file. null: it is in another file, or the program ended. */
  at: string | null;
  /** The first one is where the program is. */
  calls: string[];
  /** The arguments and local variables of the first call with debug information. */
  variables: string[];
  registers: string[];
  /** Each text of `reads`, with its bytes. */
  memory: string[];
  /** The calls of the other threads, when a signal or the time stopped the program. */
  threads: string[];
  /** What the program wrote, in the last stop. */
  output: string[];
  /** Why there are no more stops, in the last one, when the program did not end. */
  notes: string[];
}

export interface RunLimits {
  /** Where to stop, and what the user called it. `address` null: a function of a library, such as `malloc` or `libc:malloc`. `isImport`: the address is only the code that jumps to the library. Without any, only a signal or the end stops it. */
  places: readonly { text: string; address: Address | null; isImport?: boolean }[];
  /** Which stops at `places` to give. null: all of them. */
  condition: Condition | null;
  /** What to read at each stop, such as `rsi:32` or `rsp+0x20:8`. */
  reads: readonly { text: string; size: number }[];
  stops: number;
  seconds: number;
}

const COLUMNS = 160;
/** A recursion without end has a thousand calls. The first ones and those that started it say the same. */
const FIRST_CALLS = 20;
const LAST_CALLS = 10;
const MAX_THREADS = 16;
const THREAD_CALLS = 8;
/** How long a server can take to stop the program and to describe it after the time of the user, in milliseconds. */
const MAX_SILENCE = 3000;

const linesOf = (text: string) => (text === "" ? [] : text.trimEnd().split("\n"));

/** Runs a program from its start, and says what it had each time that it stopped. */
export async function runProgram(open: OpenImage, path: string, server: string | QemuProgram, findFile: FindFile, store: LibraryStore, limits: RunLimits, say: (text: string) => void): Promise<ProgramStop[] | { problem: string }> {
  const started = await DebugSession.start(open, path, server, [], findFile, store, say);
  if ("problem" in started) return started;
  const { run } = started;
  const stops: ProgramStop[] = [];
  let isLate = false;
  let end: "ended" | "gone" | "silent" | null = null;
  let output = ""; // a server can say more when gander ends the program
  const silent = Promise.withResolvers<null>();
  const timers: Timer[] = [];
  const missing = new Map<string, string>();
  try {
    for (const { text, address, isImport = false } of limits.places) {
      const [, library, name] = /^([^:]+):([^:].*)$/.exec(text) ?? [];
      const inLibrary = address === null || isImport ? await run.findFunction(name ?? text, library ?? null) : null;
      // In the library, it also stops for the calls of other libraries. Without one place there, the calls of the program are what is left.
      const at = address !== null && (inLibrary === null || "problem" in inLibrary) ? { path, address } : inLibrary!;
      if ("problem" in at) return at;
      missing.set(keyOf(at), text);
      await run.setBreakpoint(at, true);
    }
    if (limits.condition) run.setCondition(limits.condition);
    timers.push(setTimeout(() => { isLate = true; run.interrupt(); }, limits.seconds * 1000));
    timers.push(setTimeout(() => silent.resolve(null), limits.seconds * 1000 + MAX_SILENCE));
    while (stops.length < limits.stops && !isLate && end === null) {
      const next = await Promise.race([nextStop(run, findFile, limits), silent.promise]);
      if (next === null) {
        end = "silent";
      } else if ("problem" in next) {
        return next;
      } else if (next.view === null) {
        if (stops.length === 0) return { problem: `the connection ended${run.output === "" ? "" : `: ${run.output.trim()}`}` };
        end = "gone";
      } else {
        stops.push(next.stop);
        if (next.view.at) missing.delete(keyOf(next.view.at));
        if (next.view.ended) end = "ended"; // after a signal it can go on, when it has a function for it
        output = run.output;
      }
    }
  } finally {
    for (const timer of timers) clearTimeout(timer);
    await run.stop();
  }
  const last = stops.at(-1);
  if (!last) return { problem: `the server did not answer after ${limits.seconds} s` };
  last.output = linesOf(end === null ? output : run.output);
  if (end === "gone") last.notes.push("the connection ended after this stop");
  else if (end === "silent") last.notes.push("the server did not answer after this stop");
  else if (isLate && end === null) last.notes.push(`gander ended it after ${limits.seconds} s. --seconds gives it more`);
  else if (end === null) last.notes.push(`gander ended it at stop ${limits.stops}. --stops gives it more`);
  if (run.skipped > 0) last.notes.push(`--if left out ${run.skipped} stops at the places of --at`);
  if (run.skipped === 0) for (const text of missing.values()) last.notes.push(`it did not get to ${text}`);
  return stops;
}

/** Runs until the next stop. `view` null: the server is gone. */
async function nextStop(run: DebugSession, findFile: FindFile, limits: RunLimits): Promise<{ view: null } | { view: RunView; stop: ProgramStop } | { problem: string }> {
  const view = await run.resume({ kind: "run" });
  if (view === null) return { view };
  if ("problem" in view) return view;
  const stop = await describe(run, await withNames(run, view, findFile), limits);
  if (!view.ended && (view.isBad || run.wasInterrupted)) stop.threads = await otherThreads(run, view);
  return { view, stop };
}

const keyOf = ({ path, address }: Location) => `${path} ${address}`;

/** One line for each thread that did not stop, with its calls: a program that hangs can wait for another thread. */
async function otherThreads(run: DebugSession, { threads }: RunView): Promise<string[]> {
  const others = threads.filter(({ isActive }) => !isActive);
  const lines: string[] = [];
  for (const { id, name } of others.slice(0, MAX_THREADS)) {
    const view = await run.selectThread(id);
    if (view !== null && !("problem" in view)) lines.push(`${name}: ${view.calls.slice(0, THREAD_CALLS).map(({ where }) => where).join(" < ")}`);
  }
  return others.length > MAX_THREADS ? [...lines, `(${others.length - MAX_THREADS} more threads)`] : lines;
}

/** Gets the files of the libraries that have a call, for the names of their functions. */
async function withNames(run: DebugSession, view: RunView, findFile: FindFile): Promise<RunView> {
  const missing = new Set(view.calls.flatMap(({ at, module }) => (at === null && module ? [basename(module.path)] : [])));
  const found = await Promise.all([...missing].map((name) => run.getLibrary(name)));
  return (found.some((file) => file !== null) ? await run.look(findFile) : null) ?? view;
}

async function describe(run: DebugSession, view: RunView, { reads }: RunLimits): Promise<ProgramStop> {
  const known = view.ended ? -1 : await firstWithVariables(run, view);
  const variables = known < 0 ? [] : (await run.variables({ call: known, opened: [], columns: COLUMNS })) ?? [];
  return {
    stopped: view.stopped,
    at: view.at && view.at.path === run.path ? hex(view.at.address) : null,
    calls: withoutMiddle(view.calls.map(({ where, at }) => (at === null || where === hex(at.address) ? where : `${where}  ${hex(at.address)}`))),
    variables: variables.map(({ text }) => text.map(({ text }) => text).join("")),
    registers: view.registers.filter(({ label, value }) => value !== "" && !label.startsWith("xmm")).map(({ label, value, meaning }) => `${label} = ${value}${meaning === null ? "" : `  ${meaning}`}`),
    memory: view.ended ? [] : await Promise.all(reads.map((read) => readAt(run, read))),
    threads: [],
    output: [],
    notes: [],
  };
}

const withoutMiddle = (calls: string[]) =>
  calls.length <= FIRST_CALLS + LAST_CALLS + 1 ? calls : [...calls.slice(0, FIRST_CALLS), `(${calls.length - FIRST_CALLS - LAST_CALLS} more calls)`, ...calls.slice(-LAST_CALLS)];

async function firstWithVariables(run: DebugSession, { calls }: RunView): Promise<number> {
  for (const call of calls.keys()) if (await run.variables({ call, opened: [], columns: COLUMNS })) return call;
  return -1;
}

async function readAt(run: DebugSession, { text, size }: RunLimits["reads"][number]): Promise<string> {
  const bytes = await run.read(text, size);
  if ("problem" in bytes) return `${text}: ${bytes.problem}`;
  const letters = Buffer.from(bytes.bytes).toString("latin1").replace(/[^ -~]/g, ".");
  return `${text} = ${hex(bytes.at)}: ${bytes.bytes.toHex().replace(/(..)(?=.)/g, "$1 ")}  ${letters}`;
}
