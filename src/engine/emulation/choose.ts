import { Target } from "../../debugger/index.ts";
import { startEmulator } from "../../emulator/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { integerBytes, integerOf } from "../run/integers.ts";
import { RETURN, STACK, STACK_SIZE } from "./layout.ts";
import { loadProgram } from "./loadProgram.ts";

/** A function that chooses only looks at the processor. One that takes longer waits for something that is not here. */
const LONGEST = 1000;

const known = new WeakMap<OpenImage, Promise<ReadonlyMap<Address, Address>>>();

/**
 * What each function that chooses gives back, such as `memcpy` -> `__memcpy_sse2_unaligned`, with the addresses of the file.
 * The system calls them when the program starts. They run in an emulator of their own, so the one of the user starts clean.
 */
export function chooseFunctions(open: OpenImage, base: bigint): Promise<ReadonlyMap<Address, Address>> {
  let chosen = known.get(open);
  if (!chosen) known.set(open, (chosen = runResolvers(open, base)));
  return chosen;
}

async function runResolvers(open: OpenImage, base: bigint): Promise<ReadonlyMap<Address, Address>> {
  const chosen = new Map<Address, Address>();
  const resolvers = new Set(open.image.choices.map(({ resolver }) => resolver));
  if (resolvers.size === 0) return chosen;
  const channel = startEmulator();
  if ("problem" in channel) return chosen; // the caller needs one too, and says it
  const target = await Target.connect(channel);
  try {
    if (!(await loadProgram(open, target, base, chosen, null))) return chosen;
    const top = address(STACK + STACK_SIZE - 0x1000n - 8n);
    for (const resolver of resolvers) {
      await target.write(top, integerBytes(RETURN));
      await target.setRegister("rsp", integerBytes(top));
      await target.setRegister("rip", integerBytes(resolver + base));
      const timer = setTimeout(() => target.interrupt(), LONGEST);
      const { reason } = await target.run().finally(() => clearTimeout(timer));
      if (reason.kind !== "badAccess" || reason.how !== "execute" || reason.address !== RETURN) continue;
      const found = address(BigInt.asUintN(64, integerOf((await target.registers()).get("rax")!) - base));
      if (open.memory.mappingOf(found)?.permissions.execute) chosen.set(resolver, found);
    }
    return chosen;
  } finally {
    target.close();
  }
}
