import { basename } from "node:path";
import type { RegisterValues } from "../../../debugger/index.ts";
import { CoreDump, type CoreThread } from "../../../loaders/index.ts";
import { type Address, address } from "../../../shared/index.ts";
import type { OpenImage } from "../../openImage.ts";
import type { Location } from "../../project/linkScope.ts";
import { type CallQuestion, CallVariables, type VariableRow } from "../../run/callVariables.ts";
import { LiveMemory, type MemoryView } from "../../run/liveMemory.ts";
import { LiveValues, STACK_SIZE } from "../../run/liveValues.ts";
import { PageMemory } from "../../run/pageMemory.ts";
import { ProcessPlaces, stoppedText } from "../../run/processPlaces.ts";
import { readCalls } from "../../run/readCalls.ts";
import { DWARF } from "../../run/registers.ts";
import type { FoundInRun, Run, RunView } from "../../run/run.ts";
import { runValuePage } from "../../run/runValues.ts";
import { SharedRun } from "../../run/shareRun.ts";
import type { ValuePage } from "../../session/rows.ts";
import type { ValueQuestion } from "../../session/valuePage.ts";
import { CoreMemory } from "./coreMemory.ts";
import { missingText, signalText } from "./coreStacks.ts";
import { type FindFile, ModuleFiles } from "./moduleFiles.ts";

const STACK_POINTER = 7;
/** `gcore` stops a process with it to write its memory. */
const SIGSTOP = 19;

/** A process that crashed. It is like one that a debugger stopped, but it cannot run again. */
export class CoreSession implements Run {
  private thread: CoreThread;
  private readonly places: ProcessPlaces;
  private readonly memorySource: CoreMemory;
  readonly shared: SharedRun;
  private live!: LiveMemory;
  private variablesOfCalls!: CallVariables;

  private constructor(private readonly open: OpenImage, path: string, private readonly core: CoreDump, files: ModuleFiles) {
    this.thread = core.threads[0]!;
    this.places = new ProcessPlaces(open, path, files, () => core.modules);
    this.memorySource = new CoreMemory(core, () => this.places.files);
    this.shared = new SharedRun(this.places, this.memorySource, async () => this.regions());
  }

  /** `path`: the one of the open file, which must be in the memory of the process. */
  static async start(open: OpenImage, path: string, corePath: string, findFile: FindFile): Promise<{ run: CoreSession; view: RunView } | { problem: string }> {
    const core = CoreDump.read(Bun.mmap(corePath, { shared: false })); // it can have many gigabytes, and this reads only a few pages
    if ("problem" in core) return core;
    const files = new ModuleFiles(findFile);
    await files.load(core.modules);
    if (!core.modules.some((module) => files.of(module)?.path === path)) return { problem: whyOther(core, path) };
    const run = new CoreSession(open, path, core, files);
    return { run, view: await run.describe() };
  }

  async resume(): Promise<{ problem: string }> {
    return { problem: "A core dump cannot run" };
  }

  async look(findFile: FindFile): Promise<RunView> {
    const files = new ModuleFiles(findFile);
    await files.load(this.core.modules);
    this.places.files = files;
    return this.describe();
  }

  selectThread(id: string): Promise<RunView> {
    this.thread = this.core.threads.find((thread) => String(thread.id) === id)!;
    return this.describe();
  }

  find(what: Location | string): Promise<FoundInRun> {
    return this.places.find(what, registersOf(this.thread), this.live);
  }

  memory(inside: Address, around: Address, margin: number, width: number): Promise<MemoryView | null> {
    return this.live.view(inside, around, margin, width);
  }

  value(question: ValueQuestion): Promise<ValuePage | null> {
    return runValuePage(this.open, this.live, this.places, question);
  }

  variables(question: CallQuestion): Promise<VariableRow[] | null> {
    return this.variablesOfCalls.read(question);
  }

  async getLibrary(): Promise<null> {
    return null;
  }

  /** The breakpoints wait for code that runs. */
  async setBreakpoint(): Promise<boolean> {
    return true;
  }

  interrupt(): void {}

  async stop(): Promise<void> {}

  private async describe(): Promise<RunView> {
    const { core, thread, places, memorySource } = this;
    const { signal, threads } = core;
    // A new one each time, because more files can have more of the memory, and nothing changed in it.
    this.live = new LiveMemory(memorySource, async () => this.regions(), {
      startingAt: (at) => places.startingAt(at),
      meaningOf: (value) => places.nameOf(value),
      regionName: ({ name }) => basename(name),
    });
    const registers = registersOf(thread);
    const { frames, states, missing } = await readCalls(registers, core.modules, new PageMemory(memorySource), memorySource, places.files);
    this.variablesOfCalls = new CallVariables(this.open, this.live, places);
    this.variablesOfCalls.stopped(states);
    this.shared.calls = states;
    const calls = frames.map((frame) => places.callOf(frame));
    const crash = signal && signal.number !== 0 && signal.number !== SIGSTOP ? signalText(signal) : null;
    const why = crash === null ? "it did not crash" : thread === threads[0] ? crash : "another thread crashed";
    return {
      kind: "core", at: calls[0]!.at, stopped: stoppedText(why, calls[0]!) + missingText(missing), isBad: why === crash,
      waitsFor: null, ended: false, result: null, steps: null, output: "", calls,
      threads: threads.map(({ id }) => ({ id: String(id), name: `thread ${id}`, isActive: id === thread.id })),
      ...(await new LiveValues(memorySource, (value) => places.meaningOf(value)).describe(registers, (top) => this.stackAt(top))),
    };
  }

  /** The entries of the stack that the dump has. The stack can end before `STACK_SIZE`. */
  private async stackAt(top: Address): Promise<Uint8Array> {
    const memory = new PageMemory(this.memorySource);
    memory.read(top, STACK_SIZE);
    await memory.loadMissing();
    return memory.read(top, STACK_SIZE);
  }

  private regions() {
    const { regions, threads } = this.core;
    return regions.map(({ start, end, isCode, file }) => {
      const owner = threads.find(({ registers }) => registers[STACK_POINTER]! >= start && registers[STACK_POINTER]! < end);
      return { start: address(start), end: address(end), isCode, name: file?.path ?? (owner ? `[stack of thread ${owner.id}]` : "") };
    });
  }
}

function registersOf({ registers, flags, vectors }: CoreThread): RegisterValues {
  const bytesOf = (value: bigint) => {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setBigUint64(0, value, true);
    return bytes;
  };
  return new Map([
    ...DWARF.map((name, i): [string, Uint8Array] => [name, bytesOf(registers[i]!)]),
    ["eflags", bytesOf(flags).subarray(0, 4)],
    ...vectors.map((bytes, i): [string, Uint8Array] => [`xmm${i}`, bytes]),
  ]);
}

function whyOther({ modules }: CoreDump, path: string): string {
  const name = basename(path);
  if (modules.some((module) => basename(module.path) === name)) return `the core dump has another version of ${name}: its build ID is different`;
  return `the core dump is of ${basename(modules[0]?.path ?? "a process without files")}, and it does not have ${name}`;
}
