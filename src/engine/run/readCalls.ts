import type { RegisterValues, Target } from "../../debugger/index.ts";
import type { CoreModule, Frame } from "../../loaders/index.ts";
import { coreStacks } from "../crash/core/coreStacks.ts";
import type { ModuleFiles } from "../crash/core/moduleFiles.ts";
import { registerValue } from "./liveValues.ts";
import type { PageMemory } from "./pageMemory.ts";

/** In the order of the numbers of DWARF. */
const DWARF = ["rax", "rdx", "rcx", "rbx", "rsi", "rdi", "rbp", "rsp", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15", "rip"];
/** A damaged stack could ask for all the memory. */
const MAX_READS = 64;

/** The functions that did not return, from the one that runs. It asks for the memory that they need. */
export async function readCalls(registers: RegisterValues, modules: readonly CoreModule[], memory: PageMemory, target: Target, files: ModuleFiles): Promise<readonly Frame[]> {
  const moduleAt = (at: bigint) => modules.find(({ start, end }) => at >= start && at < end) ?? null;
  const state = {
    threads: [{ id: 0, registers: DWARF.map((name) => registerValue(registers, name)) }],
    signal: null, modules, moduleAt, read: (at: bigint, size: number) => memory.read(at, size),
  };
  for (let i = 0; ; i++) {
    const { frames } = coreStacks(state, files)[0]!;
    if (i === MAX_READS || !((await memory.loadMissing()) || (await files.loadMissing(target)))) return frames;
  }
}
