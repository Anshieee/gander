import { type DataLine, referenceText } from "../../engine/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { CommentText } from "./CommentText.tsx";
import { HexBytes } from "./HexBytes.tsx";
import { Panel } from "./Panel.tsx";
import { ReferenceText } from "./ReferenceText.tsx";
import { Row } from "./Row.tsx";

/** The bytes of the memory around a place, with the names and the pointers in it. */
export function DataView({ workspace, width, height }: { workspace: Workspace; width: number; height: number }) {
  const { data, panel, current, bytesPerRow } = workspace;
  const marked = current?.kind === "data" ? current : { at: address(0n), size: 0 };
  return (
    <Panel
      title={<text fg={theme.bright} wrapMode="none" truncate>{`${workspace.here!.at.toString(16)}  ${data.selected?.section ?? "(no section)"}`}</text>}
      list={data} width={width} height={height} background={theme.background}
    >
      {data.visible.map((row) => (
        <Row
          key={String(row.address)}
          selection={row !== data.selected ? "none" : panel === "main" ? "active" : "elsewhere"}
          onClick={() => {
            workspace.update({ panel: "main" });
            data.select(row.address);
          }}
        >
          <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingLeft={1} paddingRight={2}>{row.address.toString(16)}</text>
          {renderBytes(row, bytesPerRow, marked, workspace)}
        </Row>
      ))}
    </Panel>
  );
}

/** Not a component, because React in development cannot take props with lists of bigints. */
function renderBytes({ address: start, skip, bytes, inFile, names, pointers, comments }: DataLine, width: number, marked: { at: Address; size: number }, workspace: Workspace) {
  const from = Number(marked.at - start) + skip;
  const common = {
    skip, bytes, inFile, width, marked: [from, from + marked.size] as const,
    onSelect: (column: number) => workspace.selectByte(address(start + BigInt(column - skip))),
  };
  return (
    <>
      <HexBytes as="hex" {...common} />
      <HexBytes as="text" {...common} />
      {names.map(({ at, name }) => <text key={String(at)} fg={theme.data} wrapMode="none" flexShrink={0} paddingLeft={1}>{`${name}:`}</text>)}
      {pointers.map(({ at, reference, goesTo }) => (
        <box key={String(at)} flexDirection="row" flexShrink={0} paddingLeft={1}>
          <text fg={theme.dim} wrapMode="none">{"-> "}</text>
          <ReferenceText kind={reference.kind} text={referenceText(reference)} onFollow={goesTo && (() => workspace.open(goesTo))} />
        </box>
      ))}
      {comments.map(({ at, comment }) => <CommentText key={String(at)} text={comment} />)}
    </>
  );
}
