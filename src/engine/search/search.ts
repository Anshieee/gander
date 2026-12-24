import { type Address, address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { locate, type Place } from "../session/place.ts";
import { fuzzyMatch } from "./fuzzy.ts";

export interface Hit {
  place: Place;
  /** The text that was found. null: only the address is known. */
  name: string | null;
  /** The places in `name` that match the text. */
  positions: readonly number[];
}

export interface SearchResult {
  /** The best ones first. */
  hits: readonly Hit[];
  /** How many hits are left out. */
  more: number;
}

/** Finds functions and data by a part of a name, or by an address such as 0x401000, sub_401000 or 401000. */
export function search(open: OpenImage, text: string, limit: number): SearchResult {
  const { names } = open;
  const matches = [];
  // The name of a symbol also has the types of the parameters, so it would match text that has nothing to do with the function.
  for (const [name, addresses] of text === "" ? [] : /^_[ZR]/.test(text) ? names.encoded() : names.all()) {
    const match = fuzzyMatch(text, name);
    if (match) matches.push({ name, addresses, ...match });
  }
  // The shorter name first, so "main" comes before "main_loop".
  matches.sort((a, b) => b.score - a.score || a.name.length - b.name.length);

  // One thing can have several names. Its best one counts.
  const found = new Map<Address, Pick<Hit, "name" | "positions">>();
  for (const { name, addresses, positions } of matches) {
    for (const at of addresses) if (!found.has(at)) found.set(at, { name, positions });
  }
  const hits: Hit[] = [];
  const number = /^(?:0x|sub_|.*\.cold_)?([0-9a-f]+)$/i.exec(text);
  const place = number && locate(open, address(BigInt(`0x${number[1]}`)));
  if (place) {
    const start = place.kind === "code" ? place.function : place.kind === "value" ? place.variable : place.at;
    found.delete(start);
    hits.push({ place, name: place.kind === "code" ? names.ofFunction(start) : names.at(start), positions: [] });
  }
  let more = 0;
  for (const [at, hit] of found) {
    if (hits.length === limit) more++;
    else {
      const place = locate(open, at);
      if (place) hits.push({ place, ...hit });
    }
  }
  return { hits, more };
}

/** Finds comments by a part of their text. Without text, all of them in the order of their addresses. */
export function searchComments(open: OpenImage, text: string, limit: number): SearchResult {
  const matches = [...open.edits.comments.values()].flatMap(({ address, value }) => {
    const match = fuzzyMatch(text, value!);
    return match ? [{ address, name: value!, ...match }] : [];
  });
  matches.sort((a, b) => b.score - a.score || (a.address < b.address ? -1 : 1));
  return {
    hits: matches.slice(0, limit).map(({ address, name, positions }) => ({ place: locate(open, address)!, name, positions })),
    more: Math.max(0, matches.length - limit),
  };
}
