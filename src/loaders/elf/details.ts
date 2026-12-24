import type { Address } from "../../shared/index.ts";
import type { ImageSymbol } from "../image/symbol.ts";

export interface ElfRelocation { address: Address; type: number; symbol: number; addend: bigint }

/** A symbol whose value is not an address, such as a thread variable or the name of a source file. */
export interface OtherElfSymbol { name: string; table: ImageSymbol["table"]; type: number; section: number; value: bigint; size: bigint }

export interface ElfDetails {
  type: "executable" | "shared";
  interpreter: string | null;
  /** The libraries that the system loads with this one, in search order. */
  needed: readonly string[];
  soname: string | null;
  buildId: string | null;
  relocations: readonly ElfRelocation[];
  otherSymbols: readonly OtherElfSymbol[];
}
