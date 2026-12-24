import type { CallFrame, RegisterRule } from "../../../loaders/index.ts";
import { evaluate, type Machine } from "./expression.ts";

const STACK_POINTER = 7;
const INSTRUCTION = 16;
const MAX_FRAMES = 1000;

/** `isExact`: the instruction at `pc` did not run yet. In the others, `pc` is where a call returns. */
export interface UnwoundFrame {
  pc: bigint;
  isExact: boolean;
  /** With the numbers of DWARF. null: the function that it called did not keep it. */
  registers: readonly (bigint | null)[];
  /** The value of rsp before the call to the function. null: nothing says it. */
  frameAddress: bigint | null;
}

/** What is known about an address: the rules of its file, that it is not code, or that its file is missing. */
export type RulesAt = (pc: bigint) => CallFrame | "notCode" | "unknown";

/** Goes up the stack of a thread. `endedAt`: the address whose rules are missing. null: it got to the first function. */
export function unwind(start: readonly bigint[], load: Machine["load"], rulesAt: RulesAt): { frames: UnwoundFrame[]; endedAt: bigint | null } {
  const frames: UnwoundFrame[] = [];
  let machine: Machine = { registers: start, load };
  let isExact = true;
  while (frames.length < MAX_FRAMES) {
    const pc = machine.registers[INSTRUCTION];
    if (pc == null || pc === 0n && !isExact) break;
    const frame: UnwoundFrame = { pc, isExact, registers: machine.registers, frameAddress: null };
    frames.push(frame);
    // A call at the end of a function returns to the address after it, which can be another function.
    const rules = rulesAt(isExact ? pc : pc - 1n);
    if (rules === "unknown") return { frames, endedAt: pc };
    if (rules !== "notCode") frame.frameAddress = frameAddressOf(machine, rules);
    const next = rules === "notCode" ? afterBadCall(machine, rulesAt) : frame.frameAddress === null ? null : goUp(machine, rules, frame.frameAddress);
    if (!next) break;
    const isSignalReturn = rules !== "notCode" && rules.isSignalReturn;
    if (isSignalReturn) frame.isExact = true; // no call goes to this code, so it starts at `pc`
    const before = machine.registers[STACK_POINTER]!;
    const after = next[STACK_POINTER];
    // The handler of a signal can have a stack of its own. In any other case the caller is further up.
    if (after == null || (!isSignalReturn && after <= before)) break;
    machine = { registers: next, load };
    isExact = isSignalReturn;
  }
  return { frames, endedAt: null };
}

/** null: the data of the function is damaged. */
function frameAddressOf(machine: Machine, { frameAddress: rule }: CallFrame): bigint | null {
  if ("expression" in rule) return evaluate(rule.expression, machine);
  const base = machine.registers[rule.register];
  return base == null ? null : BigInt.asUintN(64, base + rule.offset);
}

/** The registers of the caller. null: the function has none. */
function goUp(machine: Machine, { registers, returnRegister }: CallFrame, frame: bigint): (bigint | null)[] | null {
  const next = machine.registers.map((value, register) => {
    const found = registers.get(register);
    return found ? restore(found, value, frame, machine) : register === STACK_POINTER ? frame : value;
  });
  if (!registers.has(returnRegister)) return null;
  next[INSTRUCTION] = next[returnRegister] ?? null;
  return next;
}

function restore(rule: RegisterRule, value: bigint | null, frame: bigint, machine: Machine): bigint | null {
  switch (rule.kind) {
    case "same": return value;
    case "lost": return null;
    case "stored": return machine.load(BigInt.asUintN(64, frame + rule.offset));
    case "computed": return BigInt.asUintN(64, frame + rule.offset);
    case "register": return machine.registers[rule.register] ?? null;
    case "expression": return evaluate(rule.expression, machine, [frame]);
    case "storedAtExpression": {
      const at = evaluate(rule.expression, machine, [frame]);
      return at === null ? null : machine.load(at);
    }
  }
}

/** A call to an address without code, such as null: the return address is still on the top of the stack. */
function afterBadCall({ registers, load }: Machine, rulesAt: RulesAt): (bigint | null)[] | null {
  const top = registers[STACK_POINTER];
  const caller = top == null ? null : load(top);
  if (top == null || caller === null || rulesAt(caller - 1n) === "notCode") return null;
  return registers.map((value, register) => (register === INSTRUCTION ? caller : register === STACK_POINTER ? top + 8n : value));
}
