import { useEffect } from "react";
import type { MemoryRow } from "../../engine/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Project } from "../model/project.ts";
import { theme } from "../theme.ts";
import { HexBytes } from "../view/HexBytes.tsx";
import { Link } from "../view/Link.tsx";
import { Panel } from "../view/Panel.tsx";
import { Row } from "../view/Row.tsx";

/** The address, 16 bytes in hexadecimal and as text, and some room for a pointer. */
const WIDTH_FOR_16 = 100;

/** The bytes that the code that runs has in memory now. */
export function MemoryPanel({ project, width, height }: { project: Project; width: number; height: number }) {
  const { active, runner: { memory } } = project;
  const { list, at } = memory;
  const bytesPerRow = width >= WIDTH_FOR_16 ? 16 : 8;
  useEffect(() => memory.setBytesPerRow(bytesPerRow), [memory, bytesPerRow]);
  return (
    <Panel
      title={<text fg={theme.muted} wrapMode="none" truncate>{list.page?.total === 0 ? "This memory does not exist now" : `Memory  ${list.page?.region ?? ""}`}</text>}
      list={list} width={width} height={height} background={theme.sidebar}
    >
      {list.visible.map((row) => (
        <Row
          key={String(row.address)} selection={row !== list.selected ? "none" : active.panel === "memory" ? "active" : "elsewhere"}
          onClick={() => {
            active.update({ panel: "memory" });
            list.select(row.address);
          }}
        >
          <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingLeft={1} paddingRight={2}>{row.address.toString(16)}</text>
          {renderBytes(row, bytesPerRow, at!, (value) => void memory.follow(value))}
        </Row>
      ))}
    </Panel>
  );
}

/** Not a component, because React in development cannot take props with lists of bigints. */
function renderBytes({ address: start, bytes, changed, names, pointers }: MemoryRow, width: number, marked: Address, onFollow: (value: string) => void) {
  const from = Number(address(marked - start));
  const common = { skip: 0, bytes, inFile: bytes.length, width, marked: [from, from + 1] as const, changed };
  return (
    <>
      <HexBytes as="hex" {...common} />
      <HexBytes as="text" {...common} />
      {names.map(({ at, name }) => <text key={String(at)} fg={theme.data} wrapMode="none" flexShrink={0} paddingLeft={1}>{`${name}:`}</text>)}
      {pointers.map(({ at, value, meaning }) => (
        <box key={String(at)} flexDirection="row" flexShrink={0} paddingLeft={1}>
          <text fg={theme.dim} wrapMode="none">{"-> "}</text>
          <Link text={meaning} color={theme.accent} onFollow={() => onFollow(value)} />
        </box>
      ))}
    </>
  );
}
