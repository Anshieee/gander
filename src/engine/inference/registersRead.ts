import type { Operand, Operation, Register } from "../../decoder/index.ts";

/** The registers whose value an instruction uses. To push one only keeps its value for the end of the function. */
export function registersRead(operation: Operation, operand: Operand | null): Register[] {
  const all = [operand?.base, operand?.index];
  switch (operation.kind) {
    case "copy": case "store": case "add": all.push(operation.from); break;
    case "compareRegister": case "addNumber": case "jumpToRegister": all.push(operation.register); break;
    case "mask": all.push(operation.to); break;
    case "other": case "load": case "address": case "compareMemory": case "push": case "pop": case "leave": case "jumpToMemory": break;
  }
  return all.filter((register) => register != null);
}
