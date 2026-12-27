/** How many instructions a compiler puts between a comparison and its jump at most. */
export const NEAR = 3;

/** The two jumps that ask the same: a compiler can take either. The other ones are another check, as `ja` and `jae`, or `ja` and `jg`. */
const OPPOSITES: Readonly<Record<string, string>> = { be: "a", nb: "ae", b: "ae", c: "ae", nc: "ae", le: "g", l: "ge", nz: "e", ne: "e", z: "e", ns: "s", no: "o", np: "p" };

/** What a jump, a `set` or a `cmov` asks. */
export function kindOfJump(mnemonic: string): string {
  const condition = mnemonic.replace(/^(?:j|set|cmov)/, "");
  return OPPOSITES[condition] ?? condition;
}
