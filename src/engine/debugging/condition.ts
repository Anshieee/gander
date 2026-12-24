import type { RegisterValues } from "../../debugger/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { findAddress } from "../run/findAddress.ts";
import { integerOf } from "../run/integers.ts";
import { REGISTERS } from "../run/liveValues.ts";

/** Says if a stop at a breakpoint is one that the user wants. */
export type Condition = (registers: RegisterValues, read: (at: Address, size: number) => Promise<Uint8Array | null>) => Promise<boolean>;

const COMPARISONS: Record<string, (a: bigint, b: bigint) => boolean> = {
  "=": (a, b) => a === b, "!=": (a, b) => a !== b, "<": (a, b) => a < b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, ">=": (a, b) => a >= b,
};

const EXAMPLES = "It can be rdi=5, edi>0x100, rsp+8:4!=0 or rdi=text:hello";
const NO_VALUES: RegisterValues = new Map(REGISTERS.map((name) => [name, new Uint8Array(8)]));

/** Reads `rdi=5`, `edi=-1`, `rsp+8:4>0x10` (4 bytes of memory) or `rdi=text:hello` (the text at the pointer). Numbers have no sign when they are compared. */
export function parseCondition(text: string): Condition | { problem: string } {
  const [, left, comparison, right] = /^([^=!<>]+)(!=|<=|>=|=|<|>)(.+)$/s.exec(text) ?? [];
  const [, what, bytes] = /^([^:]+)(?::([1-8]))?$/.exec(left?.trim() ?? "") ?? [];
  const problem = { problem: `${text} is not a condition. ${EXAMPLES}` };
  if (what === undefined || comparison === undefined || right === undefined) return problem;
  const half = /^(?:e(ax|bx|cx|dx|si|di|bp|sp)|r(8|9|1[0-5])d)$/i.exec(what);
  const place = half ? `r${half[1] ?? half[2]}` : what;
  if (findAddress(place, NO_VALUES) === null) return problem;
  const size = bytes === undefined ? (half ? 4 : 8) : Number(bytes);
  const valueOf = async (registers: RegisterValues, read: Parameters<Condition>[1]) => {
    const value = BigInt.asUintN(64, findAddress(place, registers)!);
    if (bytes === undefined) return BigInt.asUintN(size * 8, value);
    const found = await read(address(value), size);
    return found && integerOf(Uint8Array.from({ length: 8 }, (_, i) => found[i] ?? 0));
  };
  if (right.startsWith("text:")) {
    if (comparison !== "=" && comparison !== "!=") return problem;
    const wanted = Buffer.from(`${right.slice(5)}\0`);
    return async (registers, read) => {
      const at = await valueOf(registers, read);
      const found = at === null ? null : await read(address(at), wanted.length);
      return (found !== null && wanted.equals(found)) === (comparison === "=");
    };
  }
  const [, sign, digits] = /^(-?)(0x[0-9a-f]+|\d+)$/i.exec(right.trim()) ?? [];
  if (digits === undefined) return problem;
  const wanted = BigInt.asUintN(size * 8, sign === "-" ? -BigInt(digits) : BigInt(digits));
  return async (registers, read) => {
    const value = await valueOf(registers, read);
    return value !== null && COMPARISONS[comparison]!(value, wanted);
  };
}
