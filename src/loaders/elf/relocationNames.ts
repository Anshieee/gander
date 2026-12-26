import { CHOSEN, type ElfDetails, type ElfRelocation, RELATIVE } from "./details.ts";
import { KINDS } from "./object/relocationKind.ts";

/** The names of the x86-64 psABI, by number. */
const NAMES: readonly (string | undefined)[] = [
  "NONE", "64", "PC32", "GOT32", "PLT32", "COPY", "GLOB_DAT", "JUMP_SLOT", "RELATIVE", "GOTPCREL",
  "32", "32S", "16", "PC16", "8", "PC8", "DTPMOD64", "DTPOFF64", "TPOFF64", "TLSGD",
  "TLSLD", "DTPOFF32", "GOTTPOFF", "TPOFF32", "PC64", "GOTOFF64", "GOTPC32", "GOT64", "GOTPCREL64", "GOTPC64",
  "GOTPLT64", "PLTOFF64", "SIZE32", "SIZE64", "GOTPC32_TLSDESC", "TLSDESC_CALL", "TLSDESC", "IRELATIVE", "RELATIVE64", undefined,
  undefined, "GOTPCRELX", "REX_GOTPCRELX", "CODE_4_GOTPCRELX",
];

/** How many bytes the ones that only a loader knows write. */
const LOADER_SIZES: ReadonlyMap<number, number> = new Map([[0, 0], [6, 8], [7, 8], [RELATIVE, 8], [16, 8], [36, 16], [CHOSEN, 8], [38, 8]]);
const COPY = 5;

export interface NamedRelocation {
  /** Such as `R_X86_64_RELATIVE`. */
  type: string;
  /** How many bytes it writes. null: gander does not know the type. */
  size: number | null;
  /** null: it is not about a symbol. */
  symbol: string | null;
}

export function nameRelocation({ relocationSymbols }: ElfDetails, { type, symbol: index }: ElfRelocation): NamedRelocation {
  const symbol = index === 0 ? undefined : relocationSymbols[index];
  const name = NAMES[type];
  return {
    type: name === undefined ? `type ${type}` : `R_X86_64_${name}`,
    size: type === COPY ? Number(symbol?.size ?? 0n) : LOADER_SIZES.get(type) ?? KINDS.get(type)?.size ?? null,
    symbol: symbol?.name || null,
  };
}
