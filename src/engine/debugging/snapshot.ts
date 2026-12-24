import type { RegisterValues, Thread } from "../../debugger/index.ts";
import type { Frame } from "../../loaders/index.ts";
import type { CallState } from "../run/placeValue.ts";
import type { ModuleFiles } from "../crash/core/moduleFiles.ts";
import { PageMemory } from "../run/pageMemory.ts";
import { readCalls } from "../run/readCalls.ts";
import type { Process } from "./process.ts";

/** What a process has while it does not run. The registers and the calls are those of the active thread. */
export interface Snapshot {
  registers: RegisterValues;
  memory: PageMemory;
  threads: readonly Thread[];
  frames: readonly Frame[];
  states: readonly CallState[];
}

/** Asks for all that it can at the same time, because each answer can take long. */
export async function takeSnapshot(process: Process, files: ModuleFiles): Promise<Snapshot> {
  const { modules, target, knownPlace } = process;
  const memory = new PageMemory(target);
  if (knownPlace) memory.read(knownPlace.stack, 1);
  const [registers, threads] = await Promise.all([process.registers(), target.threads(), modules.refresh(), memory.loadMissing()]);
  await files.load(modules.list);
  const { frames, states } = await readCalls(registers, modules.list, memory, target, files);
  return { registers, memory, threads, frames, states };
}
