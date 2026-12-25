const NUMBER_AT_END = /^(\S+) (.*), (0x[0-9a-f]+|\d+)$/;
const BYTE = /^(?:byte ptr .*|[abcd][hl]|(?:[sd]i|[sb]p)l|r(?:8|9|1\d)b)$/;
/** Fewer letters than this are more often a number, when the instruction uses more than one byte. */
const LEAST = 3;

/**
 * The letters that the number at the end of an instruction has, as in `cmp al, 0x6f` or `mov dword ptr [rdi], 0x3254524b`, to
 * draw them next to it. null: it is only a number. `hasReference`: it is an address.
 */
export function lettersIn(instruction: string, hasReference: boolean): string | null {
  const [, mnemonic, before, number] = NUMBER_AT_END.exec(instruction) ?? [];
  if (number === undefined || hasReference) return null;
  const digits = BigInt(number).toString(16);
  const text = Buffer.from(digits.padStart(digits.length + (digits.length % 2), "0"), "hex").reverse().toString("latin1");
  if (!/^[ -~]+$/.test(text)) return null;
  if (text.length === 1) return BYTE.test(before!) && (mnemonic === "cmp" || mnemonic === "mov") ? `'${text}'` : null;
  return /[a-z0-9]/i.test(text) && (text.length >= LEAST || mnemonic === "cmp") ? JSON.stringify(text) : null;
}
