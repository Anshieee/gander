import type { RegisterValues, Thread } from "../../debugger/index.ts";
import type { ModuleFiles } from "../crash/core/moduleFiles.ts";
import { PageMemory } from "../run/pageMemory.ts";
import { readCalls } from "../run/readCalls.ts";
import type { RunCall } from "../run/run.ts";
import type { Process } from "./process.ts";

/** What a process has while it does not run. The registers and the calls are those of the active thread. */
export interface Snapshot {
  registers: RegisterValues;
  memory: PageMemory;
  threads: readonly Thread[];
  calls: readonly (Omit<RunCall, "where"> & { name: string | null; pc: bigint; isExact: boolean })[];
}

/** Asks for all that it can at the same time, because each answer can take long. */
export async function takeSnapshot(process: Process, files: ModuleFiles): Promise<Snapshot> {
  const { modules, target, knownPlace } = process;
  const memory = new PageMemory(target);
  if (knownPlace) memory.read(knownPlace.stack, 1);
  const [registers, threads] = await Promise.all([process.registers(), target.threads(), modules.refresh(), memory.loadMissing()]);
  await files.load(modules.list);
  const calls = (await readCalls(registers, modules.list, memory, target, files)).map(({ pc, name, isExact }) => {
    const at = isExact ? pc! : pc! - 1n; // the call, and not where it returns
    const module = modules.at(at);
    return { name, pc: pc!, isExact: isExact!, at: module && files.locate(module, at), module: module && { path: module.path, buildId: module.buildId, offset: null } };
  });
  return { registers, memory, threads, calls };
}
