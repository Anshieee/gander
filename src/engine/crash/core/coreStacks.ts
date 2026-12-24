import { basename } from "node:path";
import type { CoreDump, Frame, Module, Signal, Stack } from "../../../loaders/index.ts";
import { hex } from "../../../shared/index.ts";
import type { ModuleFiles } from "./moduleFiles.ts";
import { type RulesAt, unwind } from "./unwind.ts";

const SIGNALS: Record<number, string> = {
  3: "SIGQUIT", 4: "SIGILL", 5: "SIGTRAP", 6: "SIGABRT", 7: "SIGBUS", 8: "SIGFPE", 9: "SIGKILL", 11: "SIGSEGV", 13: "SIGPIPE", 15: "SIGTERM", 24: "SIGXCPU", 25: "SIGXFSZ", 31: "SIGSYS",
};

/** What is known of a process that does not run: one that crashed, or one that a debugger stopped. */
export type StoppedProcess = Pick<CoreDump, "threads" | "signal" | "modules" | "moduleAt" | "read">;

/** The calls of each thread. `files`: those of the modules, already loaded. */
export function coreStacks(core: StoppedProcess, files: ModuleFiles): Stack[] {
  const rulesAt: RulesAt = (pc) => {
    const module = core.moduleAt(pc);
    if (!module) return "notCode";
    const rules = files.rulesOf(module);
    return rules?.frames.at(pc - module.start + rules.start) ?? "unknown";
  };
  const nameAt = (pc: bigint) => {
    const module = core.moduleAt(pc);
    if (!module) return null;
    const file = files.of(module);
    return file?.symbolAt(pc - module.start + file.start)?.name ?? null;
  };
  const load = (at: bigint) => {
    const bytes = core.read(at, 8);
    return bytes.length < 8 ? null : new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0, true);
  };
  return core.threads.map(({ id, registers }, i) => {
    const { frames, endedAt } = unwind(registers, load, rulesAt);
    const missing = endedAt === null ? null : core.moduleAt(endedAt);
    const about = i === 0 && core.signal ? signalText(core.signal) : `thread ${id}`;
    return {
      title: missing && !files.of(missing) ? `${about}. The next calls need the file ${basename(missing.path)}` : about,
      frames: frames.map(({ pc, isExact }, index): Frame => ({ index, pc, isExact, name: (isExact ? null : nameAt(pc - 1n)) ?? nameAt(pc), nameOffset: null, module: describe(core, pc), source: null })),
    };
  });
}

function describe(core: StoppedProcess, pc: bigint): Module | null {
  const module = core.moduleAt(pc);
  return module && { path: module.path, buildId: module.buildId, offset: { from: "memory", value: pc - module.start } };
}

/** Such as `SIGSEGV at 0x10, which is not in memory`. */
function signalText({ number, code, address }: Signal): string {
  const name = SIGNALS[number] ?? `signal ${number}`;
  if (address === null) return name;
  const why = name !== "SIGSEGV" ? "" : code === 1 ? ", which is not in memory" : code === 2 ? ", which does not allow it" : "";
  return `${name} at ${hex(address)}${why}`;
}
