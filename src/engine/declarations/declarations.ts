import type { DebugFunction, TypeTable } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Editor } from "../edits/editFile.ts";
import type { Spread } from "../spread/spread.ts";

/** What a function takes and returns. `header`: one that the user or an agent included has a function with that name. */
export interface DeclaredFunction { by: Editor | "header"; function: DebugFunction }

/** What the compiler says about the declarations. */
export interface Described {
  functions: ReadonlyMap<Address, DeclaredFunction>;
  /** The functions of headers that the image takes from libraries, by name. */
  imports: ReadonlyMap<string, DebugFunction>;
  /** null: nobody declared anything. */
  types: TypeTable | null;
}

export const NOTHING: Described = { functions: new Map(), imports: new Map(), types: null };

/** What the user and agents declared about an image, as the compiler describes it. It changes with each edit. */
export class Declarations {
  described = NOTHING;
  /** What the other functions learn from the declarations. null: nobody looked yet. */
  spread: Spread | null = null;

  get types(): TypeTable | null {
    return this.described.types;
  }

  /** The source that the rest comes from. */
  source = "";

  replace(source: string, described: Described): void {
    this.source = source;
    this.described = described;
    this.spread = null;
  }
}
