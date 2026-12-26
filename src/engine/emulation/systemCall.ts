import type { RegisterValues } from "../../debugger/index.ts";
import { systemCallName } from "../debugging/systemCalls.ts";
import { registerValue } from "../run/liveValues.ts";

/** The system call that the registers ask for, with its first arguments. */
export function systemCallOf(registers: RegisterValues): { name: string; values: readonly bigint[] } {
  return { name: systemCallName(Number(registerValue(registers, "rax"))), values: ["rdi", "rsi", "rdx"].map((name) => registerValue(registers, name)) };
}
