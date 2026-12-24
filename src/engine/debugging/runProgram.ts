import { basename } from "node:path";
import type { QemuProgram } from "../../debugger/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { FindFile } from "../crash/core/moduleFiles.ts";
import type { OpenImage } from "../openImage.ts";
import type { RunView } from "../run/run.ts";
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
  /** What the program wrote, in the last stop. */
  output: string[];
}

export interface RunLimits {
  /** Where to stop. Without any, only a crash or the end stops it. */
  places: readonly Address[];
  /** What to read at each stop, such as `rsi:32` or `rsp+0x20:8`. */
  reads: readonly { text: string; size: number }[];
  stops: number;
  seconds: number;
}

const COLUMNS = 160;

const linesOf = (text: string) => (text === "" ? [] : text.trimEnd().split("\n"));

/** Runs a program from its start, and says what it had each time that it stopped. */
export async function runProgram(open: OpenImage, path: string, server: string | QemuProgram, findFile: FindFile, store: LibraryStore, limits: RunLimits, say: (text: string) => void): Promise<ProgramStop[] | { problem: string }> {
  const started = await DebugSession.start(open, path, server, limits.places.map((address) => ({ path, address })), findFile, store, say);
  if ("problem" in started) return started;
  const { run } = started;
  const stops: ProgramStop[] = [];
  let isLate = false;
  let hasEnded = false;
  let output = ""; // a server can say more when gander ends the program
  const timer = setTimeout(() => { isLate = true; run.interrupt(); }, limits.seconds * 1000);
  try {
    while (stops.length < limits.stops && !isLate) {
      const view = await run.resume({ kind: "run" });
      if (view === null) return { problem: `the connection ended${run.output === "" ? "" : `: ${run.output.trim()}`}` };
      if ("problem" in view) return view;
      stops.push(await describe(run, await withNames(run, view, findFile), limits));
      hasEnded = view.ended;
      output = run.output;
      if (view.ended || view.isBad) break;
    }
  } finally {
    clearTimeout(timer);
    await run.stop();
  }
  const last = stops.at(-1);
  if (last) last.output = linesOf(hasEnded ? run.output : output);
  return stops;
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
    calls: view.calls.map(({ where, at }) => (at === null ? where : `${where}  ${hex(at.address)}`)),
    variables: variables.map(({ text }) => text.map(({ text }) => text).join("")),
    registers: view.registers.filter(({ label, value }) => value !== "" && !label.startsWith("xmm")).map(({ label, value, meaning }) => `${label} = ${value}${meaning === null ? "" : `  ${meaning}`}`),
    memory: view.ended ? [] : await Promise.all(reads.map((read) => readAt(run, read))),
    output: [],
  };
}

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
