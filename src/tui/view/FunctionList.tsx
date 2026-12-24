import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { markColor } from "./MarkText.tsx";
import { Panel } from "./Panel.tsx";
import { Row } from "./Row.tsx";

const COLORS = { code: theme.text, stub: theme.muted, importStub: theme.import };

const SIGNS = { reviewed: "+", suspicious: "!" };

export function FunctionList({ workspace, width, height }: { workspace: Workspace; width: number; height: number }) {
  const { functions, panel, filter } = workspace;
  return (
    <Panel title={<text fg={theme.muted}>{filter === "all" ? "Functions" : `Functions: ${filter}`}</text>} list={functions} height={height} width={width} background={theme.sidebar}>
      {functions.visible.map((row) => (
        <Row
          key={String(row.address)}
          selection={row !== functions.selected ? "none" : panel === "functions" ? "active" : "elsewhere"}
          onClick={() => workspace.open({ kind: "code", function: row.address, at: row.address })}
        >
          <text fg={row.mark ? markColor(row.mark) : undefined} wrapMode="none" flexShrink={0}>{row.mark ? SIGNS[row.mark.mark] : " "}</text>
          <text fg={COLORS[row.kind]} wrapMode="none" truncate paddingRight={1}>{row.name}</text>
        </Row>
      ))}
    </Panel>
  );
}
