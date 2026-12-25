import type { Address } from "../../shared/index.ts";

/** What the user or an agent says that the analysis cannot find, or finds wrong. */
export interface Corrections {
  /** Whether the code after a call runs. By the first slot of an import, the start of a function, or the address of one call. */
  returns: ReadonlyMap<Address, boolean>;
}

export const NO_CORRECTIONS: Corrections = { returns: new Map() };

/** The same text for the same corrections, for the names of what they change. Empty: there are none. */
export function keyOfCorrections({ returns }: Corrections): string {
  if (returns.size === 0) return "";
  const lines = [...returns].map(([at, does]) => `returns ${at} ${does}`).sort();
  return new Bun.CryptoHasher("sha256").update(lines.join("\n")).digest("hex");
}
