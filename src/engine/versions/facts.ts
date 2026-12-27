import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { type CodeShape, contentOf } from "./codeShape.ts";
import { kindOfJump, NEAR } from "./jumps.ts";

const NUMBER = /, (-?(?:0x[0-9a-f]+|\d+))$/;
const FIELD = /\[(?:[^\]]*?) ([+-]) (0x[0-9a-f]+|\d+)\]/;
/** A place of the stack is another one with other options. */
const STACK = /\[(?:rsp|rbp -|rip)/;
const COMPARISON = /^(?:cmp|test|u?comis[sd])$/;
const SHIFT = /^(?:sh[lr]|sa[lr])$/;

const numberOf = (text: string) => (text.startsWith("-") ? -BigInt(text.slice(1)) : BigInt(text));

/**
 * What a function does that stays when the compiler gets other options: the numbers, fields, texts and imports that it uses, and what
 * it compares. Not the order, the registers or the stack. The functions that it calls are in `CodeShape.references`.
 */
export function factsOf(open: OpenImage, { positions, references }: CodeShape): ReadonlySet<string> {
  const facts = new Set<string>();
  const outer = new Map<number, Address>(references.map(({ index, to }) => [index, to]));
  const rows = positions.map((position) => open.code.text(position));
  for (const [index, { mnemonic, operands }] of rows.entries()) {
    const to = outer.get(index);
    if (to !== undefined) {
      const content = contentOf(open, to);
      if (content !== "") facts.add(content);
      continue;
    }
    if (mnemonic === "nop" || mnemonic === "call" || mnemonic.startsWith("j")) continue;
    const [, text] = NUMBER.exec(operands) ?? [];
    let number = text === undefined ? null : numberOf(text);
    if (COMPARISON.test(mnemonic)) {
      const jump = rows.slice(index + 1, index + 1 + NEAR).find((row) => /^(?:j(?!mp)|set|cmov)/.test(row.mnemonic));
      if (jump === undefined) continue;
      let kind = kindOfJump(jump.mnemonic);
      if (number !== null && (kind === "a" || kind === "g")) [number, kind] = [number + 1n, `${kind}e`]; // more than 4 is 5 or more
      const [one, other] = operands.split(", ");
      facts.add(`compare ${mnemonic === "test" ? (one === other ? "0" : `bits ${number}`) : number} ${kind}`);
      if (number !== null) facts.add(`number ${number}`);
    } else if (number !== null && !operands.startsWith("rsp")) facts.add(`${SHIFT.test(mnemonic) ? "shift" : "number"} ${number}`);
    const [, sign, distance] = STACK.test(operands) ? [] : FIELD.exec(operands) ?? [];
    if (distance !== undefined) facts.add(`${mnemonic === "lea" ? "number" : "field"} ${numberOf(distance) * (sign === "-" ? -1n : 1n)}`);
  }
  return facts;
}
