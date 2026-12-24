import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { Panel } from "./Panel.tsx";
import { Row } from "./Row.tsx";

export const FUNCTIONS_WIDTH = 32;

export function FunctionList({ workspace, height }: { workspace: Workspace; height: number }) {
  const { functions, panel } = workspace;
  return (
    <Panel title={<text fg={theme.muted}>Functions</text>} list={functions} height={height} width={FUNCTIONS_WIDTH} background={theme.sidebar}>
      {functions.visible.map((row) => (
        <Row
          key={String(row.address)}
          selection={row !== functions.selected ? "none" : panel === "functions" ? "active" : "elsewhere"}
          onClick={() => workspace.open({ kind: "code", function: row.address, at: row.address })}
        >
          <text fg={row.kind === "importStub" ? theme.import : theme.text} wrapMode="none" truncate paddingX={1}>{row.name}</text>
        </Row>
      ))}
    </Panel>
  );
}
