import { type Address, hex } from "../../shared/index.ts";
import type { CodeFunction } from "../discovery/function.ts";

/** The values of one switch that go to the same place. */
export interface Cases {
  /** The jump of the switch. null: the function has only one. */
  from: Address | null;
  /** In order, without the ones that go where all other values go. */
  values: { first: bigint; last: bigint }[];
  /** All other values go here too. */
  isDefault: boolean;
}

/** What gets to each place that the switches of a function go to. A switch that the user corrected has no known values. */
export function findCases({ switches }: Pick<CodeFunction, "switches">): Map<Address, Cases[]> {
  const all = new Map<Address, Cases[]>();
  for (const { from: jump, first, otherwise, targets } of switches) {
    const from = switches.length > 1 ? jump : null;
    if (first === null) continue;
    const found = new Map<Address, Cases>();
    if (otherwise !== null) found.set(otherwise, { from, values: [], isDefault: true });
    for (const [i, to] of targets.entries()) {
      if (to === otherwise) continue;
      const value = first + BigInt(i);
      const cases = found.get(to);
      const last = cases?.values.at(-1);
      if (!cases) found.set(to, { from, values: [{ first: value, last: value }], isDefault: false });
      else if (last!.last === value - 1n) last!.last = value;
      else cases.values.push({ first: value, last: value });
    }
    for (const [to, cases] of found) all.set(to, [...(all.get(to) ?? []), cases]);
  }
  return all;
}

/** A place can have hundreds of cases. The command `switches` gives them all. */
const SHOWN = 8;

/** Such as `case 3, 5..7`, and `case 3 of 0x1639` when the function has more switches. */
export function casesText({ from, values, isDefault }: Cases): string {
  const of = from === null ? "" : ` of ${hex(from)}`;
  if (isDefault) return `default${of}`;
  const shown = values.slice(0, SHOWN).map(({ first, last }) => (first === last ? `${first}` : `${first}..${last}`)).join(", ");
  return `case ${shown}${values.length > SHOWN ? ` and ${values.length - SHOWN} more` : ""}${of}`;
}
