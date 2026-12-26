import type { SourceLine } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { CorrectionKind } from "../corrections/corrections.ts";
import type { DataRow } from "../data/dataRows.ts";
import type { CodeRange } from "../discovery/function.ts";
import type { AddressEdit } from "../edits/editFile.ts";
import type { FunctionMark } from "../edits/mark.ts";
import type { FramePlace } from "../inference/frame.ts";
import type { ListingRow } from "../listing/listing.ts";
import type { IncomingText } from "../spread/describeIncoming.ts";
import type { UseText } from "../uses/describeUse.ts";
import type { ValueText } from "../values/valueSource.ts";
import type { ValueLine } from "../values/valueLines.ts";
import type { Place, Target } from "./place.ts";

/** The rows around an address, out of a list that can be too long to send. */
export interface Rows<Row> {
  /** How many rows come before these ones. */
  first: number;
  total: number;
  rows: readonly Row[];
}

export interface FunctionRow { address: Address; name: string; kind: "code" | "importStub" | "stub"; mark: FunctionMark | null }

/** `goesTo`: the place that the row refers to. `numberGoesTo`: the same for its `number`. */
export type ListingLine = ListingRow & { goesTo: Target | null; numberGoesTo: Target | null; corrected: readonly Correction[] };

/** What the user or an agent said about the analysis at a place. */
export type Correction = AddressEdit & { kind: CorrectionKind; value: string };

export interface FunctionListing extends Rows<ListingLine> {
  /** Where it starts. */
  function: Address;
  parts: readonly CodeRange[];
  name: string;
  signature: string | null;
  /** What the user or an agent declared, in C. */
  prototype: string | null;
  fromOthers: readonly IncomingText[];
  neverReturns: boolean;
  declared: SourceLine | null;
  /** About the function, and not about its first instruction. */
  corrected: readonly Correction[];
  mark: FunctionMark | null;
}

/** `line`: its place in the list. */
export interface FrameRow extends FramePlace { line: number }

export interface FramePage extends Rows<FrameRow> {
  /** The function has so much code that gander does not follow its stack. */
  isTooLarge: boolean;
}

export interface DataLine extends DataRow {
  pointers: readonly (DataRow["pointers"][number] & { goesTo: Target | null })[];
}

export interface ValueRow extends Omit<ValueLine, "text"> {
  text: readonly { kind: ValueText["kind"]; text: string; goesTo: Target | null; /** As in `ValueText`. */ inRun: string | null }[];
}

export interface ValuePage extends Rows<ValueRow> {
  /** null: the program gives it none. */
  name: string | null;
  /** The variable as C declares it. */
  declaration: string;
  /** It is the value in the memory of code that runs, and not the one of the file. */
  isLive: boolean;
}

/** `goesTo`: the place that has the use. */
export interface UseRow extends UseText { address: Address; goesTo: Place; entryText: string | null }
