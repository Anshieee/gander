import { ConnectionEnded } from "../../debugger/index.ts";

/** Gives an answer for a question to a process that is gone. */
export const whenEnded = <T>(answer: T) => (error: unknown): T => {
  if (error instanceof ConnectionEnded) return answer;
  throw error;
};
