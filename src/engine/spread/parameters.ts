import type { Register } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Convention } from "../inference/convention.ts";
import type { ValueFlow } from "../inference/valueFlow.ts";

/** What this needs to know of a function that has no signature. `registers`: the ones that can have an argument, in order. `calls`: to other functions of the program. */
export interface FunctionFlow { flow: ValueFlow; registers: readonly Register[]; calls: readonly { callee: Address; convention: Convention; registers: ValueFlow["start"] }[] }

/** Whether the code of a function uses the argument in a register itself. `registers`: the ones that can have an argument, in order. */
export function isUsed({ read, kept, start }: ValueFlow, registers: readonly Register[], register: Register): boolean {
  const [node, last] = [start[register]!, start[registers.at(-1)!]!];
  if (read.has(node) || node.claims.length > 0) return true;
  // A function with `...` keeps all the registers that can have an argument on the stack, also the ones that got none.
  return kept.has(node) && (read.has(last) || !kept.has(last));
}

/**
 * Says which registers are parameters of a function without a signature. At a call, the other registers have what was
 * there before, and that says nothing about the function.
 */
export class Parameters {
  private readonly known = new Map<string, boolean>();

  /** `read`: null for a function that cannot be read. */
  constructor(private readonly read: (start: Address) => FunctionFlow | null) {}

  /** The function reads the register, or gives it to a function that does. */
  has(start: Address, register: Register): boolean {
    const seen = new Set<string>();
    const waiting: [Address, Register][] = [[start, register]];
    for (const [at, from] of waiting) {
      const key = `${at} ${from}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const known = this.known.get(key) ?? this.look(at, from, waiting);
      if (!known) continue;
      this.known.set(`${start} ${register}`, true);
      return true;
    }
    for (const key of seen) this.known.set(key, false); // all that they lead to was seen, and nothing reads it
    return false;
  }

  /** Whether the code reads it. When it does not, the functions that it goes to wait for their turn. */
  private look(start: Address, register: Register, waiting: [Address, Register][]): boolean {
    const found = this.read(start);
    if (!found) return false;
    if (isUsed(found.flow, found.registers, register)) return true;
    const node = found.flow.start[register]!;
    for (const { callee, convention, registers } of found.calls) for (const to of convention.arguments) if (registers[to] === node) waiting.push([callee, to]);
    return false;
  }
}
