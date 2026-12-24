import type { DebugFunction, TypeTable } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Editor } from "../edits/editFile.ts";
import type { Spread } from "../spread/spread.ts";

/** What the user or an agent says that a function takes and returns. */
export interface DeclaredFunction { by: Editor; function: DebugFunction }

/** What the user and agents declared about an image, as the compiler describes it. It changes with each edit. */
export class Declarations {
  functions: ReadonlyMap<Address, DeclaredFunction> = new Map();
  /** null: nobody declared anything. */
  types: TypeTable | null = null;
  /** What the other functions learn from the declarations. null: nobody looked yet. */
  spread: Spread | null = null;

  /** The source that the rest comes from. */
  source = "";

  replace(source: string, functions: ReadonlyMap<Address, DeclaredFunction>, types: TypeTable | null): void {
    this.source = source;
    this.functions = functions;
    this.types = types;
    this.spread = null;
  }
}
