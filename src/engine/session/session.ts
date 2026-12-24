import type { SourceLine } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { DiscoveredFunction } from "../discovery/function.ts";
import { createListing, type ListingRow } from "../listing/listing.ts";
import type { OpenImage } from "../openImage.ts";
import { searchFunctions, type SearchResult } from "../search/searchFunctions.ts";
import { signatureText } from "../types/typeText.ts";

/** An address in the code of a function. */
export interface Place { function: Address; at: Address }

/** The rows around an address, out of a list that can be too long to send. */
export interface Rows<Row> {
  /** How many rows come before these ones. */
  first: number;
  total: number;
  rows: readonly Row[];
}

export interface FunctionRow { address: Address; name: string; kind: DiscoveredFunction["kind"] }

/** `goesTo`: the code that the row refers to. */
export type ListingLine = ListingRow & { goesTo: Place | null };

export interface FunctionListing extends Rows<ListingLine> {
  name: string;
  signature: string | null;
  declared: SourceLine | null;
}

const MAX_HITS = 50;

/** Answers what the screen asks about an open image, with plain data. It never sends a whole list. */
export class Session {
  /** The last listing, because scrolling asks for parts of the same one. */
  private last: { function: Address; rows: readonly ListingRow[] } | null = null;

  constructor(private readonly opened: OpenImage) {}

  /** The entry point of the program. A library can have none, and then it is the first function. */
  start(): Place | null {
    const { image, functions } = this.opened;
    const at = image.entry ?? functions.addresses(0, 1)[0];
    return at === undefined ? null : this.locate(at);
  }

  functions(around: Address, margin: number): Rows<FunctionRow> {
    const { functions, names } = this.opened;
    const first = Math.max(0, functions.countBefore(around) - margin);
    const rows = functions.addresses(first, 2 * margin).map((address): FunctionRow => ({
      address, name: names.ofFunction(address), kind: functions.importAt(address) ? "importStub" : "code",
    }));
    return { first, total: functions.count, rows };
  }

  listing(place: Place, margin: number): FunctionListing {
    const { names, debug, debugFunctions } = this.opened;
    const rows = this.rowsOf(place.function);
    const middle = rows.findLastIndex(({ address }) => address <= place.at);
    const first = Math.max(0, middle - margin);
    const described = debugFunctions.get(place.function);
    return {
      name: names.ofFunction(place.function),
      signature: described ? signatureText(debug.types, described) : null,
      declared: described?.declared ?? null,
      first, total: rows.length,
      rows: rows.slice(first, first + 2 * margin).map((row) => ({ ...row, goesTo: this.targetOf(row) })),
    };
  }

  search(text: string): SearchResult {
    return searchFunctions(this.opened, text, MAX_HITS);
  }

  /** The analysis went on, so what this remembers can be old. */
  refresh(): void {
    this.last = null;
  }

  private rowsOf(start: Address): readonly ListingRow[] {
    if (this.last?.function !== start) this.last = { function: start, rows: createListing(this.opened, this.opened.functions.at(start)!) };
    return this.last.rows;
  }

  private targetOf(row: ListingRow): Place | null {
    return row.kind === "instruction" && row.reference && "address" in row.reference ? this.locate(row.reference.address) : null;
  }

  private locate(at: Address): Place | null {
    const start = this.opened.functions.startOf(at);
    return start === null ? null : { function: start, at };
  }
}
