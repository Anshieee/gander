import type { Register } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import { ARGUMENTS } from "../inference/convention.ts";
import type { ValueFlow } from "../inference/followValues.ts";

/** What this needs to know of a function that has no signature. `calls`: to other functions of the program. */
export interface FunctionFlow { flow: ValueFlow; calls: readonly { callee: Address; registers: ValueFlow["start"] }[] }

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
    const node = found.flow.start[register]!;
    if (found.flow.read.has(node) || node.claims.length > 0) return true;
    for (const { callee, registers } of found.calls) for (const to of ARGUMENTS) if (registers[to] === node) waiting.push([callee, to]);
    return false;
  }
}
