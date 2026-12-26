import { type FileNames, type Moment, parseTruth } from "./expression.ts";

/** Says if a stop at a breakpoint is one that the user wants. null: the process does not have the memory that it needs. */
export type Condition = (moment: Moment) => Promise<boolean | null>;

export const CONDITION_EXAMPLES = `It can be rdi==5, u32[rsp+8]!=0, text[rdi]=="hello" or rdx>rcx && hit>=3`;

export function parseCondition(text: string, names: FileNames): Condition | { problem: string } {
  const found = parseTruth(text, names);
  return "problem" in found ? { problem: `${text} is not a condition: ${found.problem}. ${CONDITION_EXAMPLES}` } : found.get;
}
