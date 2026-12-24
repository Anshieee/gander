import type { ValueRow } from "../../engine/index.ts";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { ReferenceText } from "./ReferenceText.tsx";

const COLORS = { plain: theme.muted, label: theme.text, number: theme.number };

/** A value in one line. `isChanged`: it was another one in the stop before. A click on a pointer goes to what it points to: a place of the file, or the memory. */
export function ValueText({ text, workspace, isChanged = false }: { text: ValueRow["text"]; workspace: Workspace; isChanged?: boolean }) {
  return text.map(({ kind, text, goesTo, inRun }, i) =>
    kind === "plain" || kind === "label" || kind === "number"
      ? <text key={i} fg={isChanged && kind !== "plain" ? theme.accent : COLORS[kind]} wrapMode="none" flexShrink={0}>{text}</text>
      : <ReferenceText key={i} kind={kind} text={text} onFollow={goesTo ? () => workspace.open(goesTo) : inRun === null ? null : () => void workspace.project.runner.memory.follow(inRun)} />);
}
