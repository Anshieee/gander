import { type Parts, partsOf, type Value } from "./shape.ts";
import { describeSimple, readCharacters, readSizedText } from "./simpleValue.ts";
import type { ValueSource, ValueText } from "./valueSource.ts";

/** Real types are not so deep. A damaged one can be inside itself. */
const MAX_DEPTH = 50;
/** The start of a long text says something only with some letters. */
const MIN_TEXT = 12;

const plain = (text: string): ValueText => ({ kind: "plain", text, to: null });

/**
 * A value in one line, as an initializer in C: `{ .function = open, .size = 0x28 }`. Parts with only zeros
 * are left out, because C fills them with zeros. The ones that do not fit in `columns` are counted: `+2`.
 */
export function lineText(source: ValueSource, value: Value, columns: number): ValueText[] {
  return write(source, value, columns, { looks: source.maxLooks, depth: 0 });
}

function write(source: ValueSource, value: Value, columns: number, budget: { looks: number; depth: number }): ValueText[] {
  if (budget.depth > MAX_DEPTH) return [plain("...")];
  const text = readCharacters(source, value);
  if (text !== null) return cut(source, { kind: "string", text, to: null }, columns);
  const sized = readSizedText(source, value);
  if (sized) return cut(source, sized, columns);
  const parts = partsOf(source.types, value);
  if (!parts) return cut(source, describeSimple(source, value), columns);

  budget.depth++;
  const { shown, hidden, all } = writeParts(source, parts, columns - 4, budget);
  budget.depth--;
  if (shown.length === 0 && hidden === 0 && all) return [plain("{}")];
  const rest = hidden > 0 || !all ? ` /* +${hidden}${all ? "" : " or more"} */` : "";
  return [plain("{ "), ...shown, plain(`${rest} }`)];
}

function writeParts(source: ValueSource, { kind, count, at }: Parts, columns: number, budget: { looks: number; depth: number }) {
  const shown: ValueText[] = [];
  let hidden = 0;
  let next = 0;
  for (let i = 0; i < count; i++) {
    if (budget.looks-- <= 0) return { shown, hidden, all: false };
    const part = at(i);
    if (isZero(source, part)) continue;
    if (hidden > 0) {
      hidden++;
      continue;
    }
    // An element says its place only when the one before it was left out.
    const label = part.label === null || (kind === "array" && i === next) ? "" : `${part.label} = `;
    const text = [...(shown.length > 0 ? [plain(", ")] : []), ...(label ? [{ ...plain(label), kind: "label" as const }] : [])];
    text.push(...write(source, part, columns - widthOf(text), budget));
    if (shown.length > 0 && widthOf(text) > columns) hidden++;
    else {
      shown.push(...text);
      columns -= widthOf(text);
      next = i + 1;
    }
    // The members of a union are the same bytes.
    if (kind === "union") break;
  }
  return { shown, hidden, all: true };
}

const widthOf = (texts: readonly ValueText[]) => texts.reduce((sum, { text }) => sum + text.length, 0);

function isZero(source: ValueSource, { at, size, bits }: Value): boolean {
  if (!bits || source.isZero(at, size)) return size > 0 && source.isZero(at, size);
  const bytes = source.read(at, size);
  for (let bit = bits.first; bit < bits.first + bits.count; bit++) if ((bytes[bit >> 3] ?? 0) & (1 << (bit & 7))) return false;
  return true;
}

/** Only a string can lose its end. A part of a name would be another name. */
function cut({ maxText }: ValueSource, value: ValueText, columns: number): ValueText[] {
  if (value.kind !== "string") return [value];
  const whole = quote(value.text);
  const kept = value.text.slice(0, Math.max(MIN_TEXT, columns - 14));
  if (whole.length <= columns || kept === value.text) return [{ ...value, text: whole }];
  return [{ ...value, text: quote(kept) }, plain(` /* +${value.text.length - kept.length}${value.text.length < maxText ? "" : " or more"} */`)];
}

/** Text in C, with the zeros between the parts of a list such as "one\\0two". */
const quote = (text: string) => `"${text.split("\0").map((part) => JSON.stringify(part).slice(1, -1)).join("\\0")}"`;
