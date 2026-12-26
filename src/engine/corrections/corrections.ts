import { type Address, address, hex } from "../../shared/index.ts";

/** What the user or an agent says that the analysis cannot find, or finds wrong. */
export interface Corrections {
  /** Whether the code after a call runs. By the first slot of an import, the start of a function, or the address of one call. */
  returns: ReadonlyMap<Address, boolean>;
  /** Whether a function starts at an address. */
  starts: ReadonlyMap<Address, boolean>;
  /** Where a jump that the program computes can go. By the address of the jump. */
  targets: ReadonlyMap<Address, Targets>;
}

export type Targets = { kind: "addresses"; addresses: readonly Address[] } | { kind: "table"; table: Address; entries: number };

/** The kinds of edits that change the analysis. */
export const CORRECTION_KINDS = ["returns", "start", "targets"] as const;
export type CorrectionKind = (typeof CORRECTION_KINDS)[number];
export const isCorrection = (kind: string): kind is CorrectionKind => (CORRECTION_KINDS as readonly string[]).includes(kind);

export const NO_CORRECTIONS: Corrections = { returns: new Map(), starts: new Map(), targets: new Map() };

/** As the edit has them: `0x401b20 0x401b48`, or `table:0x4a2000:60`. */
export const targetsText = (targets: Targets) => (targets.kind === "table" ? `table:${hex(targets.table)}:${targets.entries}` : targets.addresses.map(hex).join(" "));

export function parseTargets(text: string): Targets {
  const [kind, table, entries] = text.split(":");
  if (kind === "table") return { kind, table: address(BigInt(table!)), entries: Number(entries) };
  return { kind: "addresses", addresses: text.split(" ").map((at) => address(BigInt(at))) };
}

/** What a project from another person can have in the place of targets. */
export const isTargets = (text: string) => /^(table:0x[0-9a-f]{1,16}:[1-9]\d{0,4}|0x[0-9a-f]{1,16}( 0x[0-9a-f]{1,16})*)$/.test(text);

/** The same text for the same corrections, for the names of what they change. Empty: there are none. */
export function keyOfCorrections({ returns, starts, targets }: Corrections): string {
  const lines = [
    ...[...returns].map(([at, does]) => `returns ${at} ${does}`),
    ...[...starts].map(([at, isStart]) => `start ${at} ${isStart}`),
    ...[...targets].map(([at, to]) => `targets ${at} ${targetsText(to)}`),
  ].sort();
  return lines.length === 0 ? "" : new Bun.CryptoHasher("sha256").update(lines.join("\n")).digest("hex");
}
