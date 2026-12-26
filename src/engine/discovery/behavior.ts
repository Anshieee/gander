import type { Instruction, Register } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import { registersRead } from "../code/registersRead.ts";
import { CHANGED_BY_CALLS } from "./values.ts";
import type { Walk } from "./walk.ts";

const RSP = 4;
const RBP = 5;
const WORD = 8;
/** What has a value when a C function starts, with one bit for each register: rcx, rdx, rsp, rsi, rdi, r8 and r9. */
const GIVEN = 0b0000_0011_1101_0110;

/** What one path did so far. Heights count from where `rsp` is at the start. null: gander does not know it. */
interface State { height: number | null; frame: number | null; written: number }

/** All of it is instructions that nothing else has, and it does not go to the middle of other functions. `starts`: where the known functions start. */
export function isWholeFunction({ ranges, exits, invalid }: Walk, code: Code, starts: ReadonlySet<number>, isReached: (position: number) => boolean): boolean {
  if (invalid.length > 0 || ranges.some(({ start, end }) => isReached(start) || isReached(end - 1))) return false;
  return exits.every(({ to }) => {
    if (to === null) return true;
    const position = code.positionOf(to);
    return position !== null && (starts.has(position) || !isReached(position));
  });
}

/**
 * The walk of a place behaves like a whole function, and not like the middle of one: it does not use a register that nobody gave a
 * value to, and when it ends, the stack is as it was at the start. A case of a switch rarely does both.
 */
export function behavesLikeFunction({ ranges, switches }: Walk, start: number, code: Code): boolean {
  const cases = new Map(switches.map(({ from, targets }) => [from, targets]));
  const seen = new Set<number>();
  const queue: { position: number; state: State }[] = [{ position: start, state: { height: 0, frame: null, written: GIVEN } }];
  while (queue.length > 0) {
    let { position, state } = queue.pop()!;
    // The walk stopped after a call that never returns, so what is after one is not in its ranges.
    while (!seen.has(position) && ranges.some((range) => position >= range.start && position < range.end)) {
      const instruction = code.block(position)[0]!;
      const { flow, offset, size } = instruction;
      seen.add(offset);
      if (usesUnknown(instruction, state) || (flow.kind === "return" && state.height)) return false;
      state = after(instruction, state);
      if (state.height !== null && state.height > 0) return false; // it took what its caller has on the stack
      if (flow.kind === "jump" || flow.kind === "conditionalJump") {
        const targets: readonly Address[] = flow.to === null ? cases.get(offset) ?? [] : [flow.to];
        for (const to of new Set(targets)) queue.push({ position: code.positionOf(to) ?? -1, state });
      }
      if (flow.kind === "jump" || flow.kind === "return" || flow.kind === "stop") break;
      position = offset + size;
    }
  }
  return true;
}

function usesUnknown({ operation, access }: Instruction, { written, frame }: State): boolean {
  // To store a register on the stack can be a way to keep it, like a push.
  const keeps = operation.kind === "store" && (operation.at.base === RSP || (operation.at.base === RBP && frame !== null));
  const operand = access ?? (operation.kind === "address" ? operation.of : null);
  return registersRead(keeps ? { ...operation, from: null } : operation, operand).some((register) => !has(written, register));
}

function after({ operation, writes, flow }: Instruction, state: State): State {
  const { height, frame } = state;
  const changed = flow.kind === "call" ? CHANGED_BY_CALLS : writes;
  const next: State = { height, frame, written: state.written | changed };
  const plus = (from: number | null, distance: number) => (from === null ? null : from + distance);
  const heightOf = (register: Register | null) => (register === RSP ? height : register === RBP ? frame : null);
  switch (operation.kind) {
    case "push": return { ...next, height: plus(height, -WORD) };
    case "pop": return { ...next, height: operation.register === RSP ? null : plus(height, WORD), frame: operation.register === RBP ? null : frame };
    case "leave": return { ...next, height: plus(frame, WORD), frame: null };
  }
  let value: number | null = null;
  if (operation.kind === "copy") value = heightOf(operation.from);
  else if (operation.kind === "address" && operation.of.index === null) value = plus(heightOf(operation.of.base), Number(operation.of.displacement));
  else if (operation.kind === "addNumber") value = plus(heightOf(operation.register), Number(operation.number));
  if (has(changed, RSP)) next.height = value;
  if (has(changed, RBP)) next.frame = value;
  return next;
}

const has = (registers: number, register: Register) => ((registers >> register) & 1) === 1;
