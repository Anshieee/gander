import type { Instruction, Operand, Operation, Register } from "../../decoder/index.ts";
import { type Address, address } from "../../shared/index.ts";

/** What a register can hold, as far as a jump table needs it. Two equal objects are the same value. */
export type Value =
  | { kind: "unknown"; id: number }
  | { kind: "address"; at: Address }
  /** One entry of a table. */
  | { kind: "entry"; table: Address; index: Value; width: number }
  /** An entry plus a fixed address. */
  | { kind: "sum"; base: Address; entry: Value & { kind: "entry" } };

const REGISTERS = 16;
/** The registers that a called function may change, with one bit for each: rax, rcx, rdx, rsi, rdi and r8 to r11. */
const CHANGED_BY_CALLS = 0b0000_1111_1100_0111;
let nextId = 0;

/** "checked": the program compares it. "masked": it only keeps the low bits, so the real limit can be lower. */
export interface Limit { below: bigint; from: "checked" | "masked" }

const unknown = (): Value => ({ kind: "unknown", id: nextId++ });

/** The values on one path through a function. */
export class PathValues {
  private constructor(
    private readonly registers: Value[],
    /** What the program read from memory since the last write, by place. */
    private readonly loads: Map<string, Value>,
    private readonly limits: Map<Value, Limit>,
    /** The low bits of a value, by value and mask. Two copies with the same mask are the same value. */
    private readonly masked: Map<string, Value>,
    private compared: { value: Value; with: bigint } | null,
  ) {}

  static atStart(): PathValues {
    return new PathValues(Array.from({ length: REGISTERS }, unknown), new Map(), new Map(), new Map(), null);
  }

  fork(): PathValues {
    return new PathValues([...this.registers], new Map(this.loads), new Map(this.limits), new Map(this.masked), this.compared);
  }

  register(register: Register): Value {
    return this.registers[register]!;
  }

  /** What the value is below on this path. */
  limitOf(value: Value): Limit | null {
    return this.limits.get(value) ?? null;
  }

  /** Follows one instruction, except for the choice of a conditional jump. */
  apply({ operation, writes, writesMemory, writesFlags, flow }: Instruction): void {
    const result = "to" in operation ? { register: operation.to, value: this.resultOf(operation) } : null;
    if (writesFlags) this.compared = null;
    if (operation.kind === "compareRegister") this.compared = { value: this.register(operation.register), with: operation.with };
    if (operation.kind === "compareMemory") this.compared = { value: this.load(operation.operand, 0), with: operation.with };
    const changed = flow.kind === "call" ? CHANGED_BY_CALLS : writes;
    for (let register = 0; changed >> register; register++) if ((changed >> register) & 1) this.registers[register] = unknown();
    if (writesMemory || flow.kind === "call") this.loads.clear();
    if (result) this.registers[result.register] = result.value;
  }

  /** Learns from a conditional jump that the program took or did not take. */
  choose({ flow }: Instruction, taken: boolean): void {
    if (flow.kind !== "conditionalJump" || !this.compared) return;
    const { value, with: number } = this.compared;
    if (flow.condition === (taken ? "below" : "aboveOrEqual")) this.limits.set(value, { below: number, from: "checked" });
    if (flow.condition === (taken ? "belowOrEqual" : "above")) this.limits.set(value, { below: number + 1n, from: "checked" });
  }

  /** The value at a place in memory. */
  load(from: Operand, width: number): Value {
    const base = from.base === null ? null : this.register(from.base);
    if (from.index !== null) {
      if (base !== null && base.kind !== "address") return unknown();
      const table = address(BigInt.asUintN(64, (base?.at ?? 0n) + from.displacement));
      return from.scale === width ? { kind: "entry", table, index: this.register(from.index), width } : unknown();
    }
    if (base !== null && base.kind !== "unknown") return unknown();
    const place = `${base?.id ?? ""}+${from.displacement}`;
    let value = this.loads.get(place);
    if (!value) this.loads.set(place, value = unknown());
    return value;
  }

  private resultOf(operation: Extract<Operation, { to: Register }>): Value {
    switch (operation.kind) {
      case "copy": return this.register(operation.from);
      case "load": return this.load(operation.from, operation.width);
      case "add": return this.add(this.register(operation.to), this.register(operation.from));
      case "mask": return operation.with < 0n ? unknown() : this.mask(this.register(operation.to), operation.with);
      case "address": {
        const { base, index, scale, displacement } = operation.of;
        if (index !== null) return base !== null && scale === 1 && displacement === 0n ? this.add(this.register(base), this.register(index)) : unknown();
        if (base === null) return { kind: "address", at: address(displacement) };
        const value = this.register(base);
        return value.kind === "address" ? { kind: "address", at: address(BigInt.asUintN(64, value.at + displacement)) } : unknown();
      }
    }
  }

  private mask(value: Value, mask: bigint): Value {
    if (value.kind !== "unknown") return unknown();
    const key = `${value.id}&${mask}`;
    let result = this.masked.get(key);
    if (!result) {
      this.masked.set(key, result = unknown());
      this.limits.set(result, { below: mask + 1n, from: "masked" });
    }
    return result;
  }

  private add(a: Value, b: Value): Value {
    if (a.kind === "address" && b.kind === "entry") return { kind: "sum", base: a.at, entry: b };
    if (b.kind === "address" && a.kind === "entry") return { kind: "sum", base: b.at, entry: a };
    return unknown();
  }
}
