import { theme } from "../theme.ts";

/** What the user or an agent wrote, at the end of a row. */
export function CommentText({ text }: { text: string }) {
  return <text fg={theme.comment} wrapMode="none" flexShrink={0} paddingLeft={2}>{`; ${text}`}</text>;
}
