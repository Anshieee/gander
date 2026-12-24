/** A problem in the input. gander reports it and continues. */
export interface Diagnostic {
  /** The part of the file with the problem, such as "section headers". */
  part: string;
  problem: string;
}
