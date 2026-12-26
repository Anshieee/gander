import type { Correction } from "../../engine/index.ts";

/** What somebody corrected at a place, and who, such as `never returns (you)`. */
export const correctionText = (corrected: readonly Correction[]): string => corrected.map((each) => `${describe(each)} (${each.by === "user" ? "you" : "an agent"})`).join(", ");

function describe({ kind, value }: Correction): string {
  switch (kind) {
    case "returns": return value === "never" ? "never returns" : "returns";
    case "start": return value === "yes" ? "a function starts here" : "no function starts here";
    case "targets": return "its targets";
  }
}
