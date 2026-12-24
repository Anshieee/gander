import { MouseButton } from "@opentui/core";
import type { ValueRow } from "../../engine/index.ts";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { CommentText } from "./CommentText.tsx";
import { Panel } from "./Panel.tsx";
import { ReferenceText } from "./ReferenceText.tsx";
import { Row } from "./Row.tsx";

const COLORS = { plain: theme.muted, label: theme.text, number: theme.number };

/** The value of a variable, with one row for each part. */
export function ValueView({ workspace, width, height }: { workspace: Workspace; width: number; height: number }) {
  const { value, panel, here, project: { runner } } = workspace;
  const { page } = value;
  // While code runs, a value can be of two moments.
  const when = !runner.view || !page ? "" : page.isLive ? "  in memory now" : "  in the file";
  return (
    <Panel
      title={<text fg={theme.bright} wrapMode="none" truncate>{`${here!.at.toString(16)}  ${page?.declaration ?? ""}${when}`}</text>}
      list={value} width={width} height={height} background={theme.background}
    >
      {value.visible.map((row) => (
        <Row
          key={row.line}
          selection={row !== value.selected ? "none" : panel === "main" ? "active" : "elsewhere"}
          onClick={() => {
            workspace.update({ panel: "main" });
            value.select(row.line);
          }}
        >
          <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingLeft={1}>{row.address.toString(16)}</text>
          {renderOpener(row, workspace)}
          {row.text.map(({ kind, text, goesTo, inRun }, i) =>
            kind === "plain" || kind === "label" || kind === "number"
              ? <text key={i} fg={COLORS[kind]} wrapMode="none" flexShrink={0}>{text}</text>
              : <ReferenceText key={i} kind={kind} text={text} onFollow={goesTo ? () => workspace.open(goesTo) : inRun === null ? null : () => void runner.memory.follow(inRun)} />)}
          {row.comments.map(({ at, comment }) => <CommentText key={String(at)} text={comment} />)}
        </Row>
      ))}
    </Panel>
  );
}

/** The triangle that opens or closes a value with parts. */
function renderOpener({ depth, line, parts }: ValueRow, workspace: Workspace) {
  const mark = !parts || line !== parts.firstLine ? " " : parts.open ? "\u25be" : "\u25b8";
  return (
    <text
      fg={theme.accent} wrapMode="none" flexShrink={0} paddingLeft={1 + 2 * depth}
      onMouseDown={(event) => {
        if (event.button !== MouseButton.LEFT || !parts) return;
        event.stopPropagation(); // the row would select itself
        workspace.toggle(parts);
      }}
    >
      {`${mark} `}
    </text>
  );
}
