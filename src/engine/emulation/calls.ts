import type { RegisterValues } from "../../debugger/index.ts";
import type { CoreModule } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { instructionOf } from "../crash/findCrash.ts";
import type { ModuleFiles } from "../crash/core/moduleFiles.ts";
import type { OpenImage } from "../openImage.ts";
import { PageMemory } from "../run/pageMemory.ts";
import type { CallState } from "../run/placeValue.ts";
import { readCalls } from "../run/readCalls.ts";
import type { Emulation } from "./emulation.ts";

/** `at`: the call that waits, or the next instruction. `returnsTo`: the one after it. */
export interface EmulatedCall { at: Address; returnsTo: Address; state: CallState }

/** The functions of the file that did not return, from the one that runs. */
export async function readEmulatedCalls(open: OpenImage, emulation: Emulation, registers: RegisterValues, files: ModuleFiles): Promise<EmulatedCall[]> {
  const { mappings } = open.image;
  const [first, last] = [mappings[0]!, mappings.at(-1)!];
  const module: CoreModule = { path: "", start: emulation.toProgram(first.address), end: emulation.toProgram(address(last.address + last.size)), buildId: null };
  await files.load([module]);
  const { frames, states } = await readCalls(registers, [module], new PageMemory(emulation.target), emulation.target, files);
  return frames.flatMap(({ pc, isExact }, i) => {
    const at = emulation.toImage(pc!); // an import, and the caller of the first function, are not in the file
    return at === null ? [] : [{ at: isExact ? at : instructionOf(open, at, false), returnsTo: at, state: states[i]! }];
  });
}
