import { placeText } from "../../engine/index.ts";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { Panel } from "./Panel.tsx";
import { Row } from "./Row.tsx";

const HOW_WIDTH = 9;

/** What uses the thing in the centre. */
export function UseList({ workspace, width, height }: { workspace: Workspace; width: number; height: number }) {
  const { uses, panel, file } = workspace;
  const total = uses.page?.total;
  const done = file.kind === "open" && file.progress.done;
  return (
    <Panel
      title={<text fg={theme.muted} wrapMode="none">{total === undefined ? "Used by" : `Used by ${total.toLocaleString("en-US")}${done ? "" : " so far"}`}</text>}
      list={uses} width={width} height={height} background={theme.sidebar}
    >
      {total === 0 ? <text fg={theme.dim} paddingX={1}>{done ? "No uses found" : "No uses found yet"}</text> : null}
      {uses.visible.map((row) => (
        <Row
          key={String(row.address)}
          selection={row !== uses.selected ? "none" : panel === "uses" ? "active" : "elsewhere"}
          onClick={() => workspace.open(row.goesTo)}
        >
          <text fg={row.how === "write" ? theme.number : theme.dim} wrapMode="none" flexShrink={0} paddingLeft={1}>{row.how.padEnd(HOW_WIDTH)}</text>
          <text fg={row.how === "pointer" ? theme.data : theme.text} wrapMode="none" truncate paddingRight={1}>{`${placeText(row)}${row.entryText ? ` ${row.entryText}` : ""}`}</text>
        </Row>
      ))}
    </Panel>
  );
}
