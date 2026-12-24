import type { DebugFunction, DebugInfo, Image, Import, TypeTable } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Functions } from "../discovery/functions.ts";
import type { Names } from "../names.ts";
import { signatureText } from "../types/typeText.ts";
import { findLibcImports } from "./libc.ts";

/** The types that a function takes and returns, as its callers see them. */
export interface Signature {
  origin: "debugInfo" | "library";
  function: DebugFunction;
  /** Where the types of the function are. */
  types: TypeTable;
}

/** What other names of a function have before it, as in `__isoc99_sscanf` and `__newlocale`. */
const PREFIX = /^__(?:isoc(?:99|23)_|(?=\w+(?:_l|locale)$))/;

/** Decides the signature of each function. */
export class Signatures {
  private readonly ofLibc: ReadonlyMap<string, DebugFunction>;
  private readonly isFromLibc: (imported: Import) => boolean;

  /** `libc`: null when the image takes nothing from other libraries. */
  constructor(
    { imports }: Image, private readonly debug: DebugInfo, private readonly debugFunctions: ReadonlyMap<Address, DebugFunction>,
    private readonly libc: DebugInfo | null, private readonly functions: Functions, private readonly names: Names,
  ) {
    this.ofLibc = new Map(libc?.functions.map((entry) => [entry.name!, entry]));
    this.isFromLibc = findLibcImports(imports);
  }

  /** The signature of the function that starts at an address. A stub has the one of what it jumps to. */
  at(address: Address): Signature | null {
    const start = this.functions.realStart(address);
    const known = this.debugFunctions.get(start);
    if (known) return { origin: "debugInfo", function: { ...known, name: this.names.given(start) ?? known.name }, types: this.debug.types };
    const imported = this.functions.importAt(start);
    return imported && this.ofImport(imported);
  }

  ofImport(imported: Import): Signature | null {
    if (!this.libc || !this.isFromLibc(imported)) return null;
    const { name } = imported;
    const found = this.ofLibc.get(name) ?? this.ofLibc.get(name.replace(PREFIX, ""));
    return found ? { origin: "library", function: { ...found, name }, types: this.libc.types } : null;
  }

  /** As C declares it. */
  textAt(start: Address): string | null {
    return textOf(this.at(start));
  }

  textOfImport(imported: Import): string | null {
    return textOf(this.ofImport(imported));
  }
}

const textOf = (signature: Signature | null) => signature && signatureText(signature.types, signature.function);
