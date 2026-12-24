import type { FunctionMark } from "../../engine/index.ts";
import { theme } from "../theme.ts";

/** Such as `suspicious: the length is not checked`. */
export function MarkText({ mark: { mark, by, why } }: { mark: FunctionMark }) {
  const text = `${by === "agent" ? "an agent says " : ""}${mark}${why ? `: ${why}` : ""}`;
  return <text fg={markColor({ mark, by })} wrapMode="none" flexShrink={0} paddingLeft={2}>{text}</text>;
}

/** The marks of agents look different from those of the user. */
export const markColor = ({ mark, by }: Pick<FunctionMark, "mark" | "by">): string => (by === "agent" ? theme.import : mark === "reviewed" ? theme.string : theme.problem);
