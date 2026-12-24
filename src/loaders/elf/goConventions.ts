import type { Address } from "../../shared/index.ts";
import type { CallingConvention } from "../image/callingConvention.ts";

/** What the table of Go says about a function. `kind`: a number for the ones that the runtime treats in a special way. */
export interface GoFunction { name: string; address: Address; kind: number; flags: number }

/** In the flags: somebody wrote the function in assembly. Go 1.17 does not say it. */
const IS_ASSEMBLY = 4;

/**
 * Assembly has its arguments on the stack. Only the packages of Go can ask for registers, and these are the functions that
 * do it: the ones with `<ABIInternal>` in the sources of Go 1.17 to 1.27.
 */
const ASSEMBLY_WITH_REGISTERS = new RegExp(`^(${[
  "runtime\\.(cmpstring|memequal(_varlen)?|memmove|memclrNoHeapPointers|memhash(32|64)?|strhash|mcall|duffcopy|duffzero|gcWriteBarrier\\w*|panic(Index|Slice|Bounds)\\w*)",
  "runtime\\.(debugCallV2|(cgoS|s)igtramp|sigreturn|sigpanic0|race(read|write|callback)\\w*|rt0_lib_go|vgetrandom1|asyncPreempt|getfp|publicationBarrier|mapinitnoop|(un)?spillArgs|switchToCrashStack0)",
  "time\\.now", "reflect\\.(makeFuncStub|methodValueCall)", "internal/bytealg\\.Compare", "internal/chacha8rand\\.block",
  "internal/runtime/maps\\.(memHash(32|64)?AES|checkMasksAndShiftsAlignment)", "internal/runtime/gc/scan\\.expandAVX512\\w*",
  "(runtime/internal|internal/runtime)/syscall(/linux)?\\.Syscall6",
].join("|")})$`);

/**
 * Between code that has its arguments in registers and code that has them on the stack, Go makes a function with the name
 * of the one that it calls. So when that one has them in registers, the one that Go made has them on the stack.
 */
export function findConventions(functions: readonly GoFunction[]): Map<Address, CallingConvention> {
  let [hasRegisters, made] = [false, 0];
  for (const { kind, flags } of functions) {
    hasRegisters ||= flags !== 0; // since 1.17, some functions of the runtime always have one
    made = Math.max(made, kind); // each version has another number for the ones that Go made, and it is always the last one
  }
  const isWritten = ({ kind }: GoFunction) => kind === 0 || kind !== made; // 0 is a normal function
  const takesRegisters = ({ name, flags }: GoFunction) => (flags & IS_ASSEMBLY) === 0 || ASSEMBLY_WITH_REGISTERS.test(name);
  const written = new Set(functions.filter((each) => isWritten(each) && takesRegisters(each)).map(({ name }) => name));
  return new Map(functions.map((each) => [each.address, hasRegisters && (isWritten(each) ? takesRegisters(each) : !written.has(each.name)) ? "goRegisters" : "goStack"]));
}
