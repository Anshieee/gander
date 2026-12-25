import type { DebugFunction, TypeTable } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Editor } from "../edits/editFile.ts";
import type { Spread } from "../spread/spread.ts";

/** What a function takes and returns. `header`: one that the user or an agent included has a function with that name. */
export interface DeclaredFunction { by: Editor | "header"; function: DebugFunction }

/** What the compiler says about the declarations. */
export interface Described {
  functions: ReadonlyMap<Address, DeclaredFunction>;
  /** The functions of headers, by name. */
  headers: ReadonlyMap<string, DebugFunction>;
  /** null: nobody declared anything. */
  types: TypeTable | null;
  /** The names of the types that the user and agents wrote themselves. The others are of headers. */
  written: ReadonlySet<string>;
}

export const NOTHING: Described = { functions: new Map(), headers: new Map(), types: null, written: new Set() };

/** What the user and agents declared about an image, as the compiler describes it. It changes with each edit. */
export class Declarations {
  described = NOTHING;
  /** What the other functions learn from the declarations. null: nobody looked yet. */
  spread: Spread | null = null;

  get types(): TypeTable | null {
    return this.described.types;
  }

  /** The source that the rest comes from, and the names that count. */
  source = "";

  replace(source: string, described: Described): void {
    this.source = source;
    this.described = described;
    this.spread = null;
  }
}
