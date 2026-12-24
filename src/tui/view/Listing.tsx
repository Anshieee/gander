import { type ListingLine, type Reference, referenceText } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import type { Workspace } from "../model/workspace.ts";
import { theme } from "../theme.ts";
import { Link } from "./Link.tsx";
import { Operands } from "./Operands.tsx";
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
  const { page, selected } = listing;
  const selectedBlock = selected?.kind === "instruction" ? selected.block.first : null;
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
          <text fg={row.kind === "instruction" && row.block.first === selectedBlock ? theme.accent : theme.border} wrapMode="none" flexShrink={0}>{` ${blockMark(row)} `}</text>
          <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingRight={2}>{row.address.toString(16)}</text>
          {row.kind === "gap"
            ? <text fg={theme.dim} wrapMode="none">{`(${row.size} bytes not reached)`}</text>
            : renderInstruction(row, listing.visible[i - 1], workspace)}
        </Row>
      ))}
    </Panel>
  );
}

/** Joins the instructions of a block with a line. */
function blockMark(row: ListingLine): string {
  if (row.kind === "gap") return " ";
  const { address, block: { first, last } } = row;
  if (first === last) return "\u2576";
  return address === first ? "\u250c" : address === last ? "\u2514" : "\u2502";
}

/** Not a component, because React in development cannot take props with lists of bigints. */
function renderInstruction(row: ListingLine & { kind: "instruction" }, before: ListingLine | undefined, workspace: Workspace) {
  const { text, target, reference, goesTo, source } = row;
  const lineBefore = before?.kind === "instruction" ? before.source : null;
  const newLine = source && (source.line !== lineBefore?.line || source.file !== lineBefore.file);
  const follow = goesTo && (() => workspace.open(goesTo));
  // The name takes the place of the address in `call 0x401000`, and goes after the instruction in any other.
  const address = target === null ? "" : hex(target);
  const inOperands = reference !== null && address !== "" && text.operands.endsWith(address);
  return (
    <>
      <text fg={theme.accent} wrapMode="none" flexShrink={0}>{`${text.mnemonic} `.padEnd(MNEMONIC_WIDTH)}</text>
      <box flexDirection="row" flexShrink={0} minWidth={OPERANDS_WIDTH} paddingRight={2}>
        <Operands
          text={inOperands ? text.operands.slice(0, -address.length) : text.operands} register={workspace.register}
          onRegister={(register) => workspace.update({ register: register === workspace.register ? null : register })}
        >
          {inOperands ? <ReferenceText kind={reference.kind} text={nameOf(reference)} onFollow={follow} /> : null}
        </Operands>
      </box>
      {reference && !inOperands ? <ReferenceText kind={reference.kind} text={referenceText(reference)} onFollow={follow} /> : null}
      {newLine ? <text fg={theme.dim} wrapMode="none" flexShrink={0} paddingLeft={reference && !inOperands ? 2 : 0}>{`${baseName(source.file)}:${source.line}`}</text> : null}
    </>
  );
}

function ReferenceText({ kind, text, onFollow }: { kind: Reference["kind"]; text: string; onFollow: (() => void) | null }) {
  const color = REFERENCE_COLORS[kind];
  return onFollow ? <Link text={text} color={color} onFollow={onFollow} /> : <text fg={color} wrapMode="none" flexShrink={0}>{text}</text>;
}

/** The color says that it is an import. */
const nameOf = (reference: Reference) => (reference.kind === "import" ? reference.import.name : referenceText(reference));

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
