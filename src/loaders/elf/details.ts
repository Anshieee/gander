import type { Address } from "../../shared/index.ts";
import type { ImageSymbol } from "../image/symbol.ts";

/** The types of x86-64 that write an address in the same image: a fixed one, and the one that a function chooses. */
export const RELATIVE = 8;
export const CHOSEN = 37;

export interface ElfRelocation { address: Address; type: number; symbol: number; addend: bigint }

/** A symbol whose value is not an address, such as a thread variable or the name of a source file. */
export interface OtherElfSymbol { name: string; table: ImageSymbol["table"]; type: number; section: number; value: bigint; size: bigint }

export interface ElfDetails {
  /** "object": the compiler wrote it for a linker, such as a .o or a .ko. gander gives its addresses. */
  type: "executable" | "shared" | "object";
  interpreter: string | null;
  /** The libraries that the system loads with this one, in search order. */
  needed: readonly string[];
  soname: string | null;
  /** The table for the loader of the system, which writes there where its list of libraries is. null: a static program. */
  dynamicTable: Address | null;
  buildId: string | null;
  relocations: readonly ElfRelocation[];
  otherSymbols: readonly OtherElfSymbol[];
}
