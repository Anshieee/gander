import type { RegisterValues } from "../../debugger/index.ts";
import type { CoreThread } from "../../loaders/index.ts";
import { coreStacks } from "../crash/core/coreStacks.ts";
import type { ModuleFiles } from "../crash/core/moduleFiles.ts";
import { registerValue } from "../run/liveValues.ts";
import type { RunCall } from "../run/run.ts";
import { PageMemory } from "./pageMemory.ts";
import type { Process } from "./process.ts";

/** In the order of the numbers of DWARF. */
const DWARF = ["rax", "rdx", "rcx", "rbx", "rsi", "rdi", "rbp", "rsp", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15", "rip"];
/** A damaged stack could ask for all the memory. */
const MAX_READS = 64;

/** What a process has while it does not run. */
export interface Snapshot { registers: RegisterValues; memory: PageMemory; calls: (Omit<RunCall, "where"> & { name: string | null; pc: bigint; isExact: boolean })[] }

/** Asks for all that it can at the same time, because each answer can take long. */
export async function takeSnapshot(process: Process, files: ModuleFiles): Promise<Snapshot> {
  const { modules, target, stop } = process;
  const memory = new PageMemory(target);
  if (stop.place) memory.read(stop.place.stack, 1);
  const [registers] = await Promise.all([process.registers(), modules.refresh(), memory.loadMissing()]);
  await files.load(modules.list);
  const threads: CoreThread[] = [{ id: 0, registers: DWARF.map((name) => registerValue(registers, name)) }];
  const state = { threads, signal: null, modules: modules.list, moduleAt: (at: bigint) => modules.at(at), read: (at: bigint, size: number) => memory.read(at, size) };
  let [stack] = coreStacks(state, files);
  for (let i = 0; i < MAX_READS && (await memory.loadMissing()); i++) [stack] = coreStacks(state, files);
  const calls = stack!.frames.map(({ pc, name, isExact }) => {
    const at = isExact ? pc! : pc! - 1n; // the call, and not where it returns
    const module = modules.at(at);
    return { name, pc: pc!, isExact: isExact!, at: module && files.locate(module, at), module: module && { path: module.path, buildId: module.buildId, offset: null } };
  });
  return { registers, memory, calls };
}
