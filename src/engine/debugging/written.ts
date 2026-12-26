import type { Output, QemuProgram } from "../../debugger/index.ts";

export const linesOf = (text: string) => (text === "" ? [] : text.trimEnd().split("\n"));

/** Without it, the end of a long output looks like all of it. */
export function cutNotes({ text, cutFrom }: Pick<Output, "text" | "cutFrom">, server: string | QemuProgram): string[] {
  if (cutFrom === null) return [];
  const last = `output has only the last ${text.length} letters`;
  if (typeof server !== "string" && server.onOutput !== null) return [last]; // who gets all the bytes knows how many there are
  return [`${last} of the ${cutFrom} bytes that the program wrote${typeof server === "string" ? "" : ". --output saves all of them"}`];
}
