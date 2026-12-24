import type { Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import { sizeOfData } from "../data/dataRows.ts";
import type { OpenImage } from "../openImage.ts";
import { FileValues } from "../values/fileValues.ts";
import { ValueLines } from "../values/valueLines.ts";

/** Somewhere the screen can go. */
export type Place =
  | { kind: "code"; function: Address; at: Address }
  /** The value of a variable whose type is known. */
  | {
    kind: "value"; variable: Address; at: Address;
    /** The parts that are open, as in `ValueLine`. */
    opened: readonly string[];
    line: number;
  }
  /** `size`: how many bytes the thing at the address has. */
  | { kind: "data"; at: Address; size: number };

/** What a row refers to. An import can be a place in another file. */
export type Target = Place | { kind: "import"; import: Import };

/** The place for an address. null: the image has nothing there. */
export function locate(open: OpenImage, at: Address): Place | null {
  const start = open.functions.startOf(at);
  if (start !== null) return { kind: "code", function: start, at };
  const variable = open.variables.at(at);
  if (variable) return { kind: "value", variable: variable.address, at, opened: [], line: new ValueLines(new FileValues(open), variable, [], 0).lineOf(at) };
  return open.memory.mappingOf(at) ? { kind: "data", at, size: sizeOfData(open, at) } : null;
}
