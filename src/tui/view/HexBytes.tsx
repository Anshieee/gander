import { MouseButton } from "@opentui/core";
import type { ReactNode } from "react";
import { theme } from "../theme.ts";

/** Columns are apart in groups of 8. */
const GROUP = 8;

interface HexBytesProps {
  /** "hex": two digits for each byte. "text": one character. */
  as: "hex" | "text";
  /** The columns before the first byte. */
  skip: number;
  bytes: Uint8Array;
  /** How many of the bytes are in the file. */
  inFile: number;
  /** The columns to highlight: from the first to before the second. */
  marked: readonly [from: number, to: number];
  width: number;
  /** The bytes that changed, by their index. */
  changed?: readonly number[];
  onSelect?: (column: number) => void;
}

/** The bytes of a row. A click selects one. */
export function HexBytes({ as, skip, bytes, inFile, marked: [from, to], width, changed = [], onSelect }: HexBytesProps) {
  const cellWidth = as === "hex" ? 3 : 1;
  const startOf = (column: number) => column * cellWidth + (as === "hex" ? Math.floor(column / GROUP) : 0);
  const cells: ReactNode[] = [];
  for (let column = 0; column < width; column++) {
    const byte = bytes[column - skip];
    const isMarked = byte !== undefined && column >= from && column < to;
    const text = byte === undefined ? " ".repeat(cellWidth === 3 ? 2 : 1) : as === "hex" ? byte.toString(16).padStart(2, "0") : isPrintable(byte) ? String.fromCharCode(byte) : ".";
    const gap = " ".repeat(startOf(column + 1) - startOf(column) - text.length);
    // The mark also covers the space up to the next byte of the same thing.
    const joined = isMarked && column + 1 < to && column + 1 < skip + bytes.length;
    cells.push(<span key={column} fg={changed.includes(column - skip) ? theme.accent : colorOf(byte, column - skip < inFile)} bg={isMarked ? theme.highlight : undefined}>{joined ? text + gap : text}</span>);
    if (!joined) cells.push(gap);
  }
  return (
    <text
      wrapMode="none" flexShrink={0} paddingRight={1}
      onMouseDown={function ({ button, x }) {
        const at = x - this.x;
        const column = Array.from({ length: width }, (_, i) => i).findLast((column) => startOf(column) <= at)!;
        if (button === MouseButton.LEFT && bytes[column - skip] !== undefined) onSelect?.(column);
      }}
    >
      {cells}
    </text>
  );
}

const isPrintable = (byte: number) => byte >= 0x20 && byte < 0x7f;

/** Zeros are dim, because there are many of them, and more so the ones that are not in the file. */
function colorOf(byte: number | undefined, inFile: boolean): string {
  if (!inFile) return theme.border;
  return byte === 0 ? theme.dim : byte !== undefined && isPrintable(byte) ? theme.string : theme.text;
}
