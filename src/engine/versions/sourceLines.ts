import type { Instruction, Register } from "../../decoder/index.ts";

/** The registers of the first six parameters, in order: rdi, rsi, rdx, rcx, r8, r9. */
const PARAMETERS: readonly Register[] = [7, 6, 2, 1, 8, 9];
const SOURCE = /^\S+\.(?:[ch]|cc|cpp|cxx|hh|hpp|hxx|inc|rs|go)$/;
/** No source has more lines. */
const MAX_LINE = 1_000_000n;

export const isSource = (text: string) => SOURCE.test(text);

/** The path of a source has the folder where somebody built the program. Debian and others use another one each time. */
export const textWithoutBuild = (text: string) => (text.startsWith("/") && isSource(text) ? text.slice(text.lastIndexOf("/") + 1) : text);

/**
 * Finds the numbers that are only a line of the source, which change with any line before it.
 * `assert`, the errors of OpenSSL and many others pass `__FILE__, __LINE__`, and some put `__func__` between the two.
 */
export class SourceLines {
  private readonly values = new Map<Register, { text: string } | { number: bigint; index: number }>();

  /** The instruction that has the line, when this one is a call with it. `text`: the text whose address this one takes. */
  read(index: number, { operation, flow, writes }: Instruction, text: string | null): number | null {
    if (flow.kind === "next") {
      for (const register of PARAMETERS) if (writes & (1 << register)) this.values.delete(register);
      if (operation.kind !== "address") return null;
      const { base, index: scaled, displacement } = operation.of;
      if (text !== null) this.values.set(operation.to, { text });
      else if (base === null && scaled === null) this.values.set(operation.to, { number: displacement, index });
      return null;
    }
    if (flow.kind === "conditionalJump") return null;
    const found = flow.kind === "call" || flow.kind === "jump" ? this.find() : null;
    this.values.clear();
    return found;
  }

  private find(): number | null {
    let isAfterSource = false;
    for (const register of PARAMETERS) {
      const value = this.values.get(register);
      if (value && "text" in value) isAfterSource ||= isSource(value.text);
      else if (isAfterSource) return value && value.number > 0n && value.number < MAX_LINE ? value.index : null;
    }
    return null;
  }
}
