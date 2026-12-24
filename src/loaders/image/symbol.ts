import type { Address } from "../../shared/index.ts";

/** A name that the file gives to an address. */
export interface ImageSymbol {
  name: string;
  address: Address;
  size: bigint;
  /** "resolver": a function that returns the address of the real one (IFUNC in ELF). */
  kind: "function" | "resolver" | "data" | "unknown";
  binding: "local" | "global" | "weak";
  /** "dynamic": the loader of the system uses it. "static": only for people and debuggers. "go": the table that a program of Go has for its stacks. */
  table: "static" | "dynamic" | "go";
  /** Only a dynamic symbol can have one. */
  version: SymbolVersion | null;
}

/** A library can have many functions with one name, each with its own version. */
export interface SymbolVersion {
  name: string;
  /** New programs are built with this one. */
  isDefault: boolean;
  /** The first version of the library. */
  isFirst: boolean;
}
