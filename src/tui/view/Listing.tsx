import { type ListingLine, type Reference, referenceText } from "../../engine/index.ts";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { Link } from "./Link.tsx";
import { Panel } from "./Panel.tsx";
import { Row } from "./Row.tsx";

const MNEMONIC_WIDTH = 9;
const OPERANDS_WIDTH = 34;

const REFERENCE_COLORS: Record<Reference["kind"], string> = {
  import: theme.import, function: theme.accent, symbol: theme.data, string: theme.string, address: theme.accent, switch: theme.muted,
};

/** The code of one function. */
export function Listing({ workspace, width, height }: { workspace: Workspace; width: number; height: number }) {
  const { listing, panel } = workspace;
  const { page } = listing;
  return (
    <Panel
      title={<text fg={theme.bright} wrapMode="none" truncate>{page?.signature ?? page?.name ?? ""}</text>}
      list={listing} width={width} height={height} background={theme.background}
    >
      {listing.visible.map((row, i) => (
        <Row
          key={String(row.address)}
          selection={row !== listing.selected ? "none" : panel === "listing" ? "active" : "elsewhere"}
          onClick={() => {
            workspace.update({ panel: "listing" });
            listing.select(row);
          }}
        >
          <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingLeft={1} paddingRight={2}>{row.address.toString(16)}</text>
          {row.kind === "gap"
            ? <text fg={theme.dim} wrapMode="none">{`(${row.size} bytes not reached)`}</text>
            : renderInstruction(row, listing.visible[i - 1], workspace)}
        </Row>
      ))}
    </Panel>
  );
}

/** Not a component, because React in development cannot take props with lists of bigints. */
function renderInstruction(row: ListingLine & { kind: "instruction" }, before: ListingLine | undefined, workspace: Workspace) {
  const { text, reference, goesTo, source } = row;
  const lineBefore = before?.kind === "instruction" ? before.source : null;
  const newLine = source && (source.line !== lineBefore?.line || source.file !== lineBefore.file);
  return (
    <>
      <text fg={theme.accent} wrapMode="none" flexShrink={0}>{`${text.mnemonic} `.padEnd(MNEMONIC_WIDTH)}</text>
      <text fg={theme.text} wrapMode="none" flexShrink={0}>{`${text.operands} `.padEnd(OPERANDS_WIDTH)}</text>
      {reference && goesTo ? <Link text={referenceText(reference)} color={REFERENCE_COLORS[reference.kind]} onFollow={() => workspace.open(goesTo)} /> : null}
      {reference && !goesTo ? <text fg={REFERENCE_COLORS[reference.kind]} wrapMode="none">{referenceText(reference)}</text> : null}
      {newLine ? <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingLeft={reference ? 2 : 0}>{`${baseName(source.file)}:${source.line}`}</text> : null}
    </>
  );
}

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
