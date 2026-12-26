import type { Operand, Operation, Register } from "../../decoder/index.ts";

/** The registers whose value an instruction uses. To push one only keeps its value for the end of the function. */
export function registersRead(operation: Operation, operand: Operand | null): Register[] {
  const all = [operand?.base, operand?.index];
  switch (operation.kind) {
    case "copy": case "store": case "add": case "addSmall": case "multiply": all.push(operation.from); break;
    case "compareRegister": case "addNumber": case "jumpToRegister": all.push(operation.register); break;
    case "mask": all.push(operation.to); break;
    // Most of them join numbers, which says nothing about a parameter.
    case "compareRegisters": case "compareWithMemory": case "xorNumber": case "xorRegister": case "xorMemory": case "orNumber": case "orRegister":
    case "other": case "load": case "address": case "compareMemory": case "push": case "pop": case "leave": case "jumpToMemory": break;
  }
  return all.filter((register) => register != null);
}
