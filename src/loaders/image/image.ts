import type { Address, Diagnostic } from "../../shared/index.ts";
import type { Coverage } from "../coverage/coverage.ts";
import type { ElfDetails } from "../elf/details.ts";
import type { FunctionHint } from "./functionHint.ts";
import type { Import } from "./import.ts";
import type { Mapping } from "./mapping.ts";
import type { Section } from "./section.ts";
import type { ImageSymbol } from "./symbol.ts";

/** What only one format has. */
export type FormatDetails = { format: "elf"; elf: ElfDetails };

/** One loaded binary, in the same shape for every format. */
export interface Image {
  architecture: "x86-64";
  entry: Address | null;
  mappings: readonly Mapping[];
  sections: readonly Section[];
  symbols: readonly ImageSymbol[];
  imports: readonly Import[];
  functionHints: readonly FunctionHint[];
  coverage: Coverage;
  diagnostics: readonly Diagnostic[];
  details: FormatDetails;
}
