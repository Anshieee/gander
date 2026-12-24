import type { Register } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Node } from "./node.ts";

/** What the registers and the stack have at one point of the code. */
export interface State {
  registers: Node[];
  /** The instruction that wrote each register last. null: it depends on the path, or none did. */
  writtenBy: (Address | null)[];
  /** The values on the stack, by their offset from `rsp` at the start of the function. */
  stack: Map<number, Stored>;
}

/** `writtenBy`: as for the registers. */
export interface Stored { value: Node; writtenBy: Address | null }

export const RSP: Register = 4;
export const RBP: Register = 5;
export const REGISTERS = 16;

export const copyState = ({ registers, writtenBy, stack }: State): State => ({ registers: [...registers], writtenBy: [...writtenBy], stack: new Map(stack) });

const isSameStored = (a: Stored | undefined, b: Stored) => a?.value === b.value && a.writtenBy === b.writtenBy;

export function isSameState(a: State, b: State): boolean {
  return a.registers.every((node, i) => node === b.registers[i] && a.writtenBy[i] === b.writtenBy[i]) && a.stack.size === b.stack.size && [...a.stack].every(([offset, stored]) => isSameStored(b.stack.get(offset), stored));
}

/** The state where several paths meet. `join` gives the value for a register or an offset that is not the same in all of them. */
export function mergeStates(states: readonly State[], join: (place: string, values: readonly Node[]) => Node): State {
  const [first, ...others] = states;
  const merged = copyState(first!);
  for (let register = 0; register < REGISTERS; register++) {
    const node = first!.registers[register]!;
    if (others.some(({ registers }) => registers[register] !== node)) merged.registers[register] = join(`register ${register}`, states.map(({ registers }) => registers[register]!));
    if (others.some(({ writtenBy }) => writtenBy[register] !== first!.writtenBy[register])) merged.writtenBy[register] = null;
  }
  for (const [offset, stored] of first!.stack) {
    // Large functions have thousands of places, and most are the same on all the paths.
    if (others.every(({ stack }) => isSameStored(stack.get(offset), stored))) continue;
    const all = states.flatMap(({ stack }) => stack.get(offset) ?? []);
    if (all.length < states.length) merged.stack.delete(offset);
    else {
      const value = all.every(({ value }) => value === stored.value) ? stored.value : join(`stack ${offset}`, all.map(({ value }) => value));
      merged.stack.set(offset, { value, writtenBy: all.every(({ writtenBy }) => writtenBy === stored.writtenBy) ? stored.writtenBy : null });
    }
  }
  return merged;
}
