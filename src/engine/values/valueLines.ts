import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { lineText } from "./lineText.ts";
import { type Parts, partsOf, shapeOf, type Value } from "./shape.ts";
import { readCharacters, type ValueText } from "./simpleValue.ts";
import type { FixedVariable } from "./variables.ts";

/** One line of the text of a variable. */
export interface ValueLine {
  /** Its place in the text. It changes when a line above opens. */
  line: number;
  depth: number;
  /** The first byte that the line is about, and how many there are. */
  address: Address;
  size: number;
  /** For the first and the last line of something with parts. */
  parts: {
    /** Such as "13.2": the third part of the part 13. */
    path: string;
    open: boolean;
    firstLine: number;
  } | null;
  text: readonly ValueText[];
  /** What the user or an agent wrote about any of its bytes. An open part leaves it to its own lines. */
  comments: readonly { at: Address; comment: string }[];
}

/** The parts that the user opened, by their index. Closed ones remember what is open inside them. */
interface OpenParts { open: boolean; inside: Map<number, OpenParts> }

/** The text of a variable, with one line for each of its parts, and one for each part of the open ones. */
export class ValueLines {
  readonly total: number;
  private readonly root: Value;
  private readonly rootParts: Parts | null;
  private readonly opened: OpenParts = { open: true, inside: new Map() };

  constructor(private readonly image: OpenImage, { address, size, type }: FixedVariable, opened: readonly string[], private readonly columns: number) {
    this.root = { label: null, shape: shapeOf(image.debug.types, type), at: address, size, bits: null };
    this.rootParts = this.partsOf(this.root);
    for (const path of opened) {
      let node = this.opened;
      for (const index of path.split(".").map(Number)) {
        let next = node.inside.get(index);
        if (!next) node.inside.set(index, next = { open: false, inside: new Map() });
        node = next;
      }
      node.open = true;
    }
    this.total = this.rootParts ? this.countLines(this.rootParts, this.opened) : 1;
  }

  /** The lines from `first` to before `end`. */
  between(first: number, end: number): ValueLine[] {
    if (this.rootParts) return [...this.linesOf(this.rootParts, this.opened, "", 0, 0, first, end)];
    const { at, size } = this.root;
    return [{ line: 0, depth: 0, address: at, size, parts: null, text: lineText(this.image, this.root, this.columns), comments: this.commentsOf(this.root) }];
  }

  /** The line with an address, when nothing is open. */
  lineOf(at: Address): number {
    if (!this.rootParts) return 0;
    const { count } = this.rootParts;
    const elementSize = this.rootParts.kind === "array" ? this.rootParts.at(0).size : null;
    if (elementSize) return Math.min(count - 1, Math.floor(Number(at - this.root.at) / elementSize));
    for (let i = 0; i < count; i++) {
      const part = this.rootParts.at(i);
      if (at < part.at + BigInt(part.size)) return i;
    }
    return count - 1;
  }

  private commentsOf({ at, size }: Value): ValueLine["comments"] {
    const inside = Array.from(this.image.edits.comments.values()).filter(({ address }) => address >= at && address < at + BigInt(size));
    return inside.sort((a, b) => (a.address < b.address ? -1 : 1)).map(({ address, value }) => ({ at: address, comment: value! }));
  }

  /** null: the value is one line, so there is nothing to open. */
  private partsOf(value: Value): Parts | null {
    if (readCharacters(this.image, value) !== null) return null;
    const parts = partsOf(this.image.debug.types, value);
    return parts && parts.count > 0 ? parts : null;
  }

  private countLines(parts: Parts, { inside }: OpenParts): number {
    let lines = parts.count;
    for (const [index, node] of inside) lines += this.extraLines(parts, index, node);
    return lines;
  }

  /** The lines that a part has because it is open. The last one closes it. */
  private extraLines(parts: Parts, index: number, node: OpenParts): number {
    const own = node.open && index < parts.count ? this.partsOf(parts.at(index)) : null;
    return own ? this.countLines(own, node) + 1 : 0;
  }

  /** `line` is the line of the first part. Only the lines from `first` to before `end` are made. */
  private *linesOf(parts: Parts, { inside }: OpenParts, path: string, depth: number, line: number, first: number, end: number): Generator<ValueLine> {
    const open = [...inside.keys()].sort((a, b) => a - b);
    for (let i = 0; i < parts.count && line < end; i++) {
      // Goes over the closed parts before the first line that is wanted.
      while (open.length > 0 && open[0]! < i) open.shift();
      const skipped = Math.min(open[0] ?? parts.count - 1, i + Math.max(0, first - line)) - i;
      i += skipped;
      line += skipped;

      const value = parts.at(i);
      const node = inside.get(i);
      const own = this.partsOf(value);
      const isOpen = own !== null && node?.open === true;
      const extra = isOpen ? this.countLines(own, node) + 1 : 0;
      const common = { depth, address: value.at, size: value.size, parts: own && { path: `${path}${i}`, open: isOpen, firstLine: line } };
      const label: ValueText[] = value.label === null ? [] : [{ kind: "label", text: `${value.label} = `, to: null }];
      if (line >= first && line < end) {
        const columns = this.columns - 2 * depth - (label[0]?.text.length ?? 0);
        const text: ValueText[] = isOpen ? [{ kind: "plain", text: "{", to: null }] : lineText(this.image, value, columns);
        yield { line, ...common, text: [...label, ...text], comments: isOpen ? [] : this.commentsOf(value) };
      }
      if (isOpen) {
        yield* this.linesOf(own, node, `${path}${i}.`, depth + 1, line + 1, first, end);
        const last = line + extra;
        if (last >= first && last < end) yield { line: last, ...common, text: [{ kind: "plain", text: "}", to: null }], comments: [] };
      }
      line += 1 + extra;
    }
  }
}
