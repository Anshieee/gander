import { basename } from "node:path";
import { CallFrames, type CoreDump, type CoreModule, type Frame, type Image, loadImage, type Module, type Signal, type Stack } from "../../../loaders/index.ts";
import { hex } from "../../../shared/index.ts";
import { type RulesAt, unwind } from "./unwind.ts";

const SIGNALS: Record<number, string> = {
  3: "SIGQUIT", 4: "SIGILL", 5: "SIGTRAP", 6: "SIGABRT", 7: "SIGBUS", 8: "SIGFPE", 9: "SIGKILL", 11: "SIGSEGV", 13: "SIGPIPE", 15: "SIGTERM", 24: "SIGXCPU", 25: "SIGXFSZ", 31: "SIGSYS",
};

/** The rules and the names of a file, and how far from its own addresses it was in memory. */
interface Rules { frames: CallFrames; image: Image; moved: bigint }

/** The calls of each thread of a core dump. `findFile` gives the file of a module, or null when it is not there. */
export async function coreStacks(core: CoreDump, findFile: (module: Module) => Promise<string | null>): Promise<Stack[]> {
  const rules = new Map<CoreModule, Rules | null>();
  // The next module of a stack is only known with the rules of the one before, so this reads the files that are in memory as code.
  await Promise.all(core.modules.map(async (module) => {
    const path = await findFile(describe(core, module.start)!);
    rules.set(module, path === null ? null : await readRules(path, module));
  }));
  const rulesAt: RulesAt = (pc) => {
    const module = core.moduleAt(pc);
    if (!module) return "notCode";
    const known = rules.get(module);
    return known?.frames.at(pc - known.moved) ?? "unknown";
  };
  const nameAt = (pc: bigint) => {
    const known = rules.get(core.moduleAt(pc)!);
    return known?.image.symbols.find(({ kind, address, size }) => kind !== "data" && pc - known.moved >= address && pc - known.moved < address + size)?.name ?? null;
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
      title: missing && !rules.get(missing) ? `${about}. The next calls need the file ${basename(missing.path)}` : about,
      frames: frames.map(({ pc, isExact }, index): Frame => ({ index, pc, isExact, name: (isExact ? null : nameAt(pc - 1n)) ?? nameAt(pc), nameOffset: null, module: describe(core, pc), source: null })),
    };
  });
}

function describe(core: CoreDump, pc: bigint): Module | null {
  const module = core.moduleAt(pc);
  return module && { path: module.path, buildId: module.buildId, offset: { from: "memory", value: pc - module.start } };
}

async function readRules(path: string, { start }: CoreModule): Promise<Rules | null> {
  const bytes = await Bun.file(path).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind === "unsupported") return null;
  const [first] = loaded.image.mappings;
  return first ? { frames: CallFrames.read(bytes), image: loaded.image, moved: start - first.address } : null;
}

/** Such as `SIGSEGV at 0x10, which is not in memory`. */
function signalText({ number, code, address }: Signal): string {
  const name = SIGNALS[number] ?? `signal ${number}`;
  if (address === null) return name;
  const why = name !== "SIGSEGV" ? "" : code === 1 ? ", which is not in memory" : code === 2 ? ", which does not allow it" : "";
  return `${name} at ${hex(address)}${why}`;
}
