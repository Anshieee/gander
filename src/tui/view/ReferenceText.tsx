import type { Reference } from "../../engine/index.ts";
import { theme } from "../theme.ts";
import { Link } from "./Link.tsx";

const COLORS: Record<Reference["kind"], string> = {
  import: theme.import, function: theme.accent, symbol: theme.data, inside: theme.data, string: theme.string, address: theme.accent, number: theme.data, switch: theme.muted,
};

/** What something refers to. A click follows it when gander can show the place. */
export function ReferenceText({ kind, text, onFollow }: { kind: Reference["kind"]; text: string; onFollow: (() => void) | null }) {
  return onFollow ? <Link text={text} color={COLORS[kind]} onFollow={onFollow} /> : <text fg={COLORS[kind]} wrapMode="none" flexShrink={0}>{text}</text>;
}
