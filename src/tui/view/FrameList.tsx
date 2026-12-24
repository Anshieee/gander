import type { FrameRow } from "../../engine/index.ts";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { Panel } from "./Panel.tsx";
import { Row } from "./Row.tsx";

const OFFSET_WIDTH = 8;

/** The places of the stack that the function in the centre uses. */
export function FrameList({ workspace, width, height }: { workspace: Workspace; width: number; height: number }) {
  const { frame, listing, panel, current } = workspace;
  const depth = current?.kind === "code" && listing.selected?.kind === "instruction" ? listing.selected.depth : null;
  return (
    <Panel
      title={<text fg={theme.muted} wrapMode="none">{depth === null ? "Stack" : `Stack, 0x${depth.toString(16)} bytes at this row`}</text>}
      list={frame} width={width} height={height} background={theme.sidebar}
    >
      {frame.page?.total === 0 ? <text fg={theme.dim} paddingX={1}>{frame.page.isTooLarge ? "The function is too large" : current?.kind === "code" ? "It uses no place of the stack" : "This is not a function"}</text> : null}
      {frame.visible.map((row) => (
        <Row
          key={row.line}
          selection={row !== frame.selected ? "none" : panel === "frame" ? "active" : "elsewhere"}
          onClick={() => {
            workspace.update({ panel: "frame" });
            frame.select(row.line);
            workspace.follow();
          }}
        >
          <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingLeft={1}>{offsetText(row.offset).padEnd(OFFSET_WIDTH)}</text>
          <text fg={theme.text} wrapMode="none" truncate flexGrow={1} flexShrink={1}>{row.type === null ? row.name : `${row.name}: ${row.type}`}</text>
          <text fg={theme.number} wrapMode="none" flexShrink={0} paddingX={1}>{sizeText(row)}</text>
        </Row>
      ))}
    </Panel>
  );
}

const offsetText = (offset: number) => (offset < 0 ? `-0x${(-offset).toString(16)}` : `0x${offset.toString(16)}`);

/** Such as `40 of 48`: its size, and the bytes until the next place. */
const sizeText = ({ size, room }: FrameRow) => (room === null || size === room ? `${size ?? "?"}` : `${size ?? "?"} of ${room}`);
