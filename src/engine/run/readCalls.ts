import type { RegisterValues } from "../../debugger/index.ts";
import type { CoreModule } from "../../loaders/index.ts";
import { type Calls, readFrames } from "../crash/core/coreStacks.ts";
import type { ModuleFiles } from "../crash/core/moduleFiles.ts";
import { registerValue } from "./liveValues.ts";
import type { MemorySource, PageMemory } from "./pageMemory.ts";
import type { CallState } from "./placeValue.ts";
import { DWARF } from "./registers.ts";

/** A damaged stack could ask for all the memory. */
const MAX_READS = 64;

/** The functions that did not return, from the one that runs. It asks for the memory that they need. */
export async function readCalls(registers: RegisterValues, modules: readonly CoreModule[], memory: PageMemory, source: MemorySource, files: ModuleFiles): Promise<Omit<Calls, "states"> & { states: CallState[] }> {
  const process = {
    moduleAt: (at: bigint) => modules.find(({ start, end }) => at >= start && at < end) ?? null,
    read: (at: bigint, size: number) => memory.read(at, size),
  };
  for (let i = 0; ; i++) {
    const calls = readFrames(process, DWARF.map((name) => registerValue(registers, name)), files);
    if (i === MAX_READS || !((await memory.loadMissing()) || (await files.loadMissing(source)))) {
      const signal = calls.states.findIndex(({ isExact }, i) => isExact && i > 0);
      return { ...calls, states: calls.states.map((state, i) => ({ ...state, vectors: signal < 0 || i < signal ? registers : null })) };
    }
  }
}
