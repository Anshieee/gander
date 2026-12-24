import { basename } from "node:path";
import { ConnectionEnded } from "../../debugger/index.ts";
import { readLoadedFile } from "../../loaders/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { type FindFile, ModuleFiles } from "../crash/core/moduleFiles.ts";
import { instructionOf } from "../crash/findCrash.ts";
import { offsetText } from "../emulation/describe.ts";
import { describeAddress, referenceText } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import type { Location } from "../project/linkScope.ts";
import { integerOf } from "../run/integers.ts";
import { Turns } from "../run/turns.ts";
import { LiveValues, STACK_SIZE } from "../run/liveValues.ts";
import { findAddress } from "../run/findAddress.ts";
import { LiveMemory, type MemoryView } from "../run/liveMemory.ts";
import type { FoundInRun, Resume, Run, RunView } from "../run/run.ts";
import { codePlaceText } from "../uses/describeUse.ts";
import type { LibraryStore } from "./libraryStore.ts";
import { numberOf, Process } from "./process.ts";
import { MEMORY_SIGNALS, signalName } from "./signals.ts";
import { takeSnapshot } from "./snapshot.ts";

/** Where siginfo has the address of the memory. */
const SIGNAL_ADDRESS = 16;
const FIRST_PAGE = 0x1000n;

/** A process that the user debugs. */
export class DebugSession implements Run {
  private readonly values: LiveValues;
  /** Ends when the process stops. null: it does not run. */
  private running: Promise<unknown> | null = null;
  /** Where the function of the active thread returns. null: nothing says it. */
  private caller: Address | null = null;
  /** The breakpoints of libraries that are not in memory yet. */
  private readonly waiting = new Map<string, Location>();
  private readonly live: LiveMemory;
  private readonly turns = new Turns();

  private constructor(private readonly open: OpenImage, private readonly path: string, private readonly process: Process, private readonly store: LibraryStore, private files: ModuleFiles) {
    this.values = new LiveValues(process.target, (value) => {
      const name = this.nameOf(value);
      return { name, text: name === null && value >= FIRST_PAGE };
    });
    this.live = new LiveMemory(process.target, () => process.regions(), {
      startingAt: (at) => {
        const place = this.files.locate(process.modules.list[0]!, at);
        return place && open.names.at(place.address);
      },
      meaningOf: (value) => this.nameOf(value),
      regionName: ({ name }) => basename(name),
    });
  }

  /** `path`: the one of the open file. `how`: `host:port`, or a command that talks with gdbserver. `breakpoints`: those that the user already put. */
  static async start(open: OpenImage, path: string, how: string, breakpoints: readonly Location[], findFile: FindFile, store: LibraryStore): Promise<{ run: DebugSession; view: RunView } | { problem: string }> {
    try {
      const process = await Process.start(open, path, how);
      if ("problem" in process) return process;
      const run = new DebugSession(open, path, process, store, filesOf(path, findFile, store));
      for (const at of breakpoints) run.waiting.set(keyOf(at), at);
      return { run, view: await run.describe() };
    } catch (error) {
      if (!(error instanceof ConnectionEnded)) throw error;
      return { problem: "gdbserver ended before the program started" };
    }
  }

  async resume(how: Resume): Promise<RunView | { problem: string } | null> {
    const { process } = this;
    switch (how.kind) {
      case "step": return this.goOn(() => process.step());
      case "stepOver": return this.goOn(() => process.stepOver());
      case "stepOut": {
        const { caller } = this;
        return caller === null ? { problem: "gander does not know where this function returns" } : this.goOn(() => process.stepOut(caller));
      }
      case "run": return this.goOn(() => process.run());
      case "runTo": {
        const to = this.toProcess(how.at);
        return to === null ? { problem: `The process does not have ${basename(how.at.path)}` } : this.goOn(() => process.runTo(to));
      }
      case "stepBack": case "giveResult": return { problem: "Only the emulator can go back" };
    }
  }

  async look(findFile: FindFile): Promise<RunView | null> {
    this.files = filesOf(this.path, findFile, this.store);
    return this.goOn(async () => {});
  }

  async selectThread(id: string): Promise<RunView | { problem: string } | null> {
    let isThere = true;
    const view = await this.goOn(async () => { isThere = await this.process.select(id); });
    return isThere ? view : { problem: `The thread ${id} ended` };
  }

  find(what: Location | string): Promise<FoundInRun> {
    return this.turns.add(() => this.findNow(what)).catch(whenEnded({ problem: "The connection with gdbserver ended" }));
  }

  private async findNow(what: Location | string): Promise<FoundInRun> {
    const { process } = this;
    const at = typeof what === "string" ? findAddress(what, await process.registers()) : this.toProcess(what);
    const region = at === null ? null : await this.live.regionOf(at);
    if (at === null || !region) return { problem: `The process has no memory at ${typeof what === "string" ? what : hex(what.address)}` };
    const module = region.isCode && typeof what === "string" ? process.modules.at(at) : null;
    if (!module) return { kind: "memory", at: address(at) };
    return { kind: "code", at: this.files.locate(module, at), module: { path: module.path, buildId: module.buildId, offset: null } };
  }

  memory(inside: Address, around: Address, margin: number, width: number): Promise<MemoryView | null> {
    return this.turns.add(() => this.live.view(inside, around, margin, width)).catch(whenEnded(null));
  }

  async getLibrary(name: string): Promise<string | null> {
    const module = this.process.modules.list.slice(1).find(({ path }) => basename(path) === name);
    if (!module || this.running) return null; // gdbserver does not answer while the process runs
    const known = this.store.find(module);
    if (known !== null) return known;
    const bytes = await this.turns.add(() => this.process.target.readFile(module.path)).catch(() => null);
    // The file on the disk can be newer than the one that the process has.
    if (!bytes || readLoadedFile(bytes)?.buildId !== module.buildId) return null;
    const file = await this.store.keep(module, bytes).catch(() => null); // the disk can be full
    if (file !== null) await this.files.loadAgain(module);
    return file;
  }

  async setBreakpoint(at: Location, isOn: boolean): Promise<boolean> {
    const found = this.toProcess(at);
    if (found !== null) {
      await this.process.setBreakpoint(found, isOn);
    } else if (isOn) {
      this.waiting.set(keyOf(at), at);
    } else {
      this.waiting.delete(keyOf(at));
    }
    return found !== null;
  }

  interrupt(): void {
    this.process.interrupt();
  }

  async stop(): Promise<void> {
    if (this.running) this.interrupt();
    await this.running;
    try {
      await this.process.close();
    } catch (error) {
      if (!(error instanceof ConnectionEnded)) throw error; // it is gone, which is what we want
    }
  }

  private async goOn(go: () => Promise<void>): Promise<RunView | null> {
    this.process.forgetInterrupt();
    const going = this.turns.add(() => this.runAndDescribe(go));
    this.running = going;
    const view = await going;
    this.running = null;
    return view;
  }

  private async runAndDescribe(go: () => Promise<void>): Promise<RunView | null> {
    try {
      await go();
      return await this.describe();
    } catch (error) {
      if (!(error instanceof ConnectionEnded)) throw error;
      return null;
    }
  }

  private async describe(): Promise<RunView> {
    const { process } = this;
    const { reason } = process.stop;
    const common = { kind: "process", waitsFor: null, result: null, steps: null } as const;
    if (process.ended) return { ...common, at: null, stopped: await this.stopText(), isBad: reason.kind === "killed", ended: true, registers: [], stack: [], threads: [], calls: [], output: process.output.text };
    const [{ registers, memory, threads, calls }, stopped] = await Promise.all([takeSnapshot(process, this.files), this.stopText()]);
    this.live.stopped(memory);
    for (const [key, at] of this.waiting) if (this.toProcess(at) !== null) {
      this.waiting.delete(key);
      await this.setBreakpoint(at, true);
    }
    const [first, second] = calls;
    this.caller = second ? address(second.pc) : null;
    const values = await this.values.describe(registers, (at) => memory.read(at, STACK_SIZE));
    return {
      ...common, ended: false, at: first!.at, isBad: reason.kind === "signal", output: process.output.text, ...values,
      threads: threads.map(({ id, name }) => ({ id, name: `${name} ${numberOf(id)}`, isActive: id === process.thread })),
      stopped: first!.at ? stopped : `${stopped}, ${first!.module ? `in ${basename(first!.module.path)}` : "outside of any file"}`,
      calls: calls.map(({ at, module, name, pc, isExact }) => {
        if (at?.path !== this.path) return { at, module, where: name ?? (module ? basename(module.path) : hex(pc)) };
        const start = isExact ? at.address : instructionOf(this.open, address(at.address + 1n), false);
        return { at: { path: this.path, address: start }, module, where: codePlaceText(this.open, start) };
      }),
    };
  }

  private async stopText(): Promise<string> {
    const { reason, thread } = this.process.stop;
    if (this.process.thread !== thread) return "another thread stopped";
    switch (reason.kind) {
      case "exited": return `it ended with ${reason.code}`;
      case "killed": return `${signalName(reason.signal)} ended it`;
      case "signal": {
        const about = MEMORY_SIGNALS.has(reason.signal) ? await this.process.target.about("siginfo") : null;
        return `${signalName(reason.signal)}${about && about.length >= SIGNAL_ADDRESS + 8 ? ` at ${hex(integerOf(about.subarray(SIGNAL_ADDRESS)))}` : ""}`;
      }
      case "interrupted": return "it was stopped while it ran";
      default: return "it is paused";
    }
  }

  /** Where the process has a place of a file. null: the file is not in its memory. */
  private toProcess({ path, address: at }: Location): Address | null {
    for (const module of this.process.modules.list) {
      const file = this.files.locate(module, module.start);
      if (file?.path === path) return address(at - file.address + module.start);
    }
    return null;
  }

  /** What a number means when it is an address of a file. */
  private nameOf(value: bigint): string | null {
    const module = this.process.modules.at(value);
    const place = module && this.files.locate(module, value);
    if (!place) return module && `${basename(module.path)}+${hex(value - module.start)}`;
    if (place.path !== this.path) {
      const symbol = this.files.of(module)!.symbolAt(place.address);
      return symbol ? `${symbol.name}${offsetText(place.address - symbol.address)}` : `${basename(module.path)}+${hex(place.address)}`;
    }
    const start = this.open.functions.startOf(place.address);
    return start === null ? referenceText(describeAddress(this.open, place.address)) : `${this.open.names.ofFunction(start)}${offsetText(place.address - start)}`;
  }
}

/** Gives an answer for a question to a process that is gone. */
const whenEnded = <T>(answer: T) => (error: unknown): T => {
  if (error instanceof ConnectionEnded) return answer;
  throw error;
};

/** The file of the program is the one that is open. */
const filesOf = (path: string, findFile: FindFile, store: LibraryStore) =>
  new ModuleFiles(async (module) => (module.path === path ? path : ((await findFile(module)) ?? store.find(module))));

const keyOf = ({ path, address: at }: Location) => `${path} ${at}`;
