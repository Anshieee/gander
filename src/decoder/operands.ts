/** A piece of the operands as the screen shows them. All the pieces together give the same text. */
export type OperandPart =
  /** `register` is the same for all the names of a register, so `eax` and `al` both have "a". */
  | { kind: "register"; text: string; register: string }
  | { kind: "number"; text: string }
  /** How much memory the instruction uses, as in `qword ptr`. */
  | { kind: "size"; text: string }
  | { kind: "other"; text: string };

const PARTS = /st\(\d\)|(?:[xyzt]?mmword|[bdfqotw]?word|byte|tbyte|xword)(?: ptr)?\b|[a-z_][a-z0-9_]*|(?:0x[0-9a-f]+|\d+)\b|[^a-z0-9_]+|./g;

/** Splits the operands that Capstone writes, only to draw them. The analysis reads `Instruction`. */
export function splitOperands(operands: string): OperandPart[] {
  return Array.from(operands.matchAll(PARTS), ([text]): OperandPart => {
    if (/^\d/.test(text)) return { kind: "number", text };
    if (/(?:word|byte)(?: ptr)?$/.test(text)) return { kind: "size", text };
    const register = registerOf(text);
    return register === null ? { kind: "other", text } : { kind: "register", text, register };
  });
}

/** The register that a name means. null: it is not the name of a register. */
function registerOf(name: string): string | null {
  const general = /^(?:[re]?([abcd])x|([abcd])[hl]|[re]?([sd]i|[sb]p|ip)|([sd]i|[sb]p)l|(r(?:8|9|1\d))[dwb]?)$/.exec(name);
  if (general) return general.slice(1).find((part) => part !== undefined)!;
  const vector = /^[xyz]mm(\d+)$/.exec(name);
  if (vector) return `xmm${vector[1]}`;
  return /^(?:[c-gs]s|mm\d|st|st\(\d\)|k\d|[cd]r\d+|bnd\d|tmm\d)$/.test(name) ? name : null;
}
