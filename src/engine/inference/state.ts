import type { Register } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Node } from "./node.ts";

/** What the registers and the stack have at one point of the code. */
export interface State {
  registers: Node[];
  /** The instruction that wrote each register last. null: it depends on the path, or none did. */
  writtenBy: (Address | null)[];
  /** The values on the stack, by their offset from `rsp` at the start of the function. */
  stack: Map<number, Node>;
}

export const RSP: Register = 4;
export const RBP: Register = 5;
export const REGISTERS = 16;

export const copyState = ({ registers, writtenBy, stack }: State): State => ({ registers: [...registers], writtenBy: [...writtenBy], stack: new Map(stack) });

/** The state where several paths meet. `join` gives the value for a register or an offset that is not the same in all of them. */
export function mergeStates(states: readonly State[], join: (place: string, values: readonly Node[]) => Node): State {
  const [first, ...others] = states;
  const merged = copyState(first!);
  for (let register = 0; register < REGISTERS; register++) {
    const node = first!.registers[register]!;
    if (others.some(({ registers }) => registers[register] !== node)) merged.registers[register] = join(`register ${register}`, states.map(({ registers }) => registers[register]!));
    if (others.some(({ writtenBy }) => writtenBy[register] !== first!.writtenBy[register])) merged.writtenBy[register] = null;
  }
  for (const [offset, node] of first!.stack) {
    if (others.some(({ stack }) => !stack.has(offset))) merged.stack.delete(offset);
    else if (others.some(({ stack }) => stack.get(offset) !== node)) merged.stack.set(offset, join(`stack ${offset}`, states.map(({ stack }) => stack.get(offset)!)));
  }
  return merged;
}
