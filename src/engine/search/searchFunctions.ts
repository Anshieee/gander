import { type Address, address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { fuzzyMatch } from "./fuzzy.ts";

export interface FunctionHit {
  /** The start of the function. */
  function: Address;
  /** The address that the text means. It can be in the middle of the function. */
  at: Address;
  name: string;
  /** The places in `name` that match the text. */
  positions: readonly number[];
}

export interface SearchResult {
  /** The best ones first. */
  hits: readonly FunctionHit[];
  /** How many hits are left out. */
  more: number;
}

/** Finds functions by a part of a name, or by an address such as 0x401000, sub_401000 or 401000. */
export function searchFunctions({ names, functions }: OpenImage, text: string, limit: number): SearchResult {
  const number = /^(?:0x|sub_)?([0-9a-f]+)$/i.exec(text);
  const at = number && address(BigInt(`0x${number[1]}`));
  const start = at && functions.startOf(at);
  const matches = [];
  for (const [name, addresses] of text === "" ? [] : names.all()) {
    const match = fuzzyMatch(text, name);
    if (match) matches.push({ name, addresses, ...match });
  }
  // The shorter name first, so "main" comes before "main_loop".
  matches.sort((a, b) => b.score - a.score || a.name.length - b.name.length);

  // A function can have several names. Its best one counts.
  const hits = new Map<Address, FunctionHit>();
  if (at !== null && start !== null) hits.set(start, { function: start, at, name: names.ofFunction(start), positions: [] });
  for (const { name, addresses, positions } of matches) {
    for (const at of addresses) if (!hits.has(at) && functions.has(at)) hits.set(at, { function: at, at, name, positions });
  }
  return { hits: [...hits.values()].slice(0, limit), more: Math.max(0, hits.size - limit) };
}
