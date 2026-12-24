import type { TypeTable } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Edits } from "../edits/edits.ts";
import type { Reference } from "../listing/reference.ts";

/** A piece of the text of a value. */
export interface ValueText {
  kind: "plain" | "label" | "number" | Reference["kind"];
  text: string;
  /** The address of the file that it refers to. */
  to: Address | null;
  /** The address that it refers to while the code runs, when it is not in the file, such as "0x7ffe10". */
  inRun?: string;
}

/** Where the values of variables come from: the file, or the memory of code that runs. The addresses of the variables are always those of the file. */
export interface ValueSource {
  readonly types: TypeTable;
  readonly comments: Edits["comments"];
  /** How many bytes of a text to read. */
  readonly maxText: number;
  /** How many parts one line looks at. An array can have millions. */
  readonly maxLooks: number;
  /** A copy of the bytes. There are fewer when the memory does not have them. */
  read(at: Address, size: number): Uint8Array<ArrayBuffer>;
  /** Why the bytes at an address are not known. null: the memory does not have them. */
  missingAt?(at: Address): string | null;
  /** There are only zeros, and the system writes nothing there. */
  isZero(at: Address, size: number): boolean;
  /** What the pointer at an address points to. `isText`: its type says that there is text. */
  describePointer(at: Address, isText: boolean): ValueText;
  /** The text with `count` bytes where the pointer at an address points to. null: there is none. */
  readText(at: Address, count: number): ValueText | null;
}
