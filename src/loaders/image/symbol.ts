import type { Address } from "../../shared/index.ts";

/** A name that the file gives to an address. */
export interface ImageSymbol {
  name: string;
  address: Address;
  size: bigint;
  /** "resolver": a function that returns the address of the real one (IFUNC in ELF). */
  kind: "function" | "resolver" | "data" | "unknown";
  binding: "local" | "global" | "weak";
  /** "dynamic": the loader of the system uses it. "static": only for people and debuggers. */
  table: "static" | "dynamic";
}
