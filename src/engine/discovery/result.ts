import type { References } from "./references.ts";

/** What the discovery of functions found, without what is fast to work out again from the code. */
export interface AnalysisResult {
  /** The positions where functions and their parts start, in order. */
  starts: Int32Array;
  /** The parts that the compiler moved away: where each one starts and where its function does, in order. */
  moved: Int32Array;
  /** Other places where functions start to run, in order. */
  entries: Int32Array;
  /** The functions that are stubs of imports. */
  stubs: Int32Array;
  /** The functions that never return, in order. The code after a call to one of them does not run. */
  endless: Int32Array;
  /** The code that was reached: the start and the end of each range, in order. */
  ranges: Int32Array;
  /** The addresses of the data that code points to, in order. They limit the jump tables. */
  data: BigUint64Array;
  /** Sorted. */
  references: References;
  /** The pointers in the data, sorted. Both numbers count as `Memory.offsetOf`. */
  pointers: References;
}

/** The part of it that comes from following the code. */
export type WalkResult = Omit<AnalysisResult, "pointers">;
