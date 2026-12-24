import type { Region } from "../../debugger/index.ts";
import type { DebugVariable } from "../../loaders/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { Edits } from "../edits/edits.ts";
import type { OpenImage } from "../openImage.ts";
import type { ValueRow } from "../session/rows.ts";
import { rowText } from "../session/valuePage.ts";
import { lineText } from "../values/lineText.ts";
import { partsOf, shapeOf, sizeOf } from "../values/shape.ts";
import { ValueLines } from "../values/valueLines.ts";
import { CallPlaces } from "./callPlaces.ts";
import { type CallState, type PlaceValue, placeValue } from "./placeValue.ts";
import { type FileInRun, RunValues, type SettledMemory } from "./runValues.ts";

/** What the screen asks about the variables of a call. `opened`: the paths of the ones that are open. */
export interface CallQuestion { call: number; opened: readonly string[]; columns: number }

/** A variable of a function that did not return, or a part of an open one. */
export interface VariableRow {
  /** Such as "2" for a variable, and "2.0.1" for a part of it. */
  path: string;
  depth: number;
  /** null: there is nothing to open. */
  isOpen: boolean | null;
  text: ValueRow["text"];
  /** Where it is in the memory of the program. null: it is somewhere else, such as in a register. */
  at: string | null;
  /** The value is not the one that it had in the stop before. */
  changed: boolean;
}

/** An open array can have millions of elements. gdb shows as many. */
const MAX_LINES = 200;
/** The comments of the user are about addresses of the file. */
const NO_COMMENTS = new Edits().comments;

/** The arguments and the local variables of the functions that did not return. */
export class CallVariables {
  private readonly places: CallPlaces;
  /** The text of each row, to know which ones changed. */
  private before: ReadonlyMap<string, string> = new Map();
  private now = new Map<string, string>();

  constructor(private readonly open: OpenImage, private readonly memory: SettledMemory, private readonly file: FileInRun) {
    this.places = new CallPlaces(open, memory, file);
  }

  /** The code ran and stopped again. */
  stopped(calls: readonly CallState[]): void {
    this.places.calls = calls;
    this.before = this.now;
    this.now = new Map();
  }

  /** null: the debug information of the open file has nothing about the function. */
  read({ call, opened, columns }: CallQuestion): Promise<VariableRow[] | null> {
    const state = this.places.calls[call];
    if (!state) return Promise.resolve(null);
    const at = this.places.addressOf(state);
    const debug = at === null ? null : this.places.functionAt(at);
    if (!debug) return Promise.resolve(null);
    // The paths count also the variables of the blocks where the code is not now, so they stay the same after a step.
    const isThere = ({ scope }: DebugVariable) => !scope || scope.some(({ start, end }) => at! >= start && at! < end);
    return this.memory.settle((regions) => [...debug.parameters, ...debug.results, ...debug.locals].flatMap((variable, i) => !isThere(variable) ? [] : this.rowsOf(variable, at!, at === debug.ranges[0]!.start, state, regions, String(i), opened, columns, `${debug.ranges[0]!.start} ${state.frameAddress}`)));
  }

  /** `owner`: the function and the place of its part of the stack, because another call to it has other variables. */
  private rowsOf(variable: DebugVariable, at: Address, isStart: boolean, state: CallState, regions: readonly Region[], path: string, opened: readonly string[], columns: number, owner: string): VariableRow[] {
    const { types } = this.open.debug;
    const shape = shapeOf(types, variable.type);
    const size = sizeOf(types, shape) ?? 0;
    const found = variable.places.find(({ range }) => !range || (at >= range.start && at < range.end));
    const isKept = !found?.range || at + 1n < found.range.end;
    // Without optimization the function writes its arguments on the stack first, and until then the place has old bytes.
    const isEarly = isStart && isAlwaysOnStack(variable);
    const value: PlaceValue = isEarly ? { kind: "pieces", pieces: [{ size, missing: "(not set yet)" }] } : placeValue(found?.place ?? null, size, state, isKept, this.places);
    const bytes = value.kind === "pieces" ? new PieceBytes(value) : null;
    const start = address(value.kind === "pieces" ? 0n : value.at);
    const toRun = (at: Address) => (value.kind === "pieces" ? null : value.kind === "file" ? this.file.toRun(at) : at);
    const source = new RunValues(this.open, this.memory, this.file, regions, {
      read: (at, size) => {
        const inRun = toRun(at);
        return bytes ? bytes.read(Number(at), size) : inRun === null ? new Uint8Array() : this.places.read(inRun, size);
      },
      comments: NO_COMMENTS,
      missingAt: (at) => bytes?.missingAt(Number(at)) ?? null,
    });

    const label = { kind: "label" as const, text: `${variable.name ?? "(no name)"} = `, goesTo: null, inRun: null };
    const own = bytes?.missing ?? null;
    const whole = { label: null, shape, at: start, size, bits: null };
    const isOpen = own !== null || variable.type === null || !partsOf(types, whole)?.count ? null : opened.includes(path);
    const row = (path: string, depth: number, isOpen: boolean | null, at: Address, text: VariableRow["text"]): VariableRow => {
      const inRun = own === null ? toRun(at) : null;
      return { path, depth, isOpen, text, at: inRun === null ? null : hex(inRun), changed: this.isNew(`${owner} ${path}`, text) };
    };
    const text = own !== null ? [{ kind: "plain" as const, text: own, to: null }] : isOpen ? [] : lineText(source, whole, columns - label.text.length);
    const first = row(path, 0, isOpen, start, [label, ...rowText(this.open, text)]);
    if (!isOpen) return [first];
    const prefix = `${path}.`;
    const inside = opened.filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length));
    const lines = new ValueLines(source, { address: start, size, name: null, type: variable.type! }, inside, columns);
    const rows = lines.between(0, MAX_LINES).flatMap(({ line, depth, address, parts, text }, i) => {
      if (parts && parts.firstLine !== line) return []; // the end of an open part
      return [row(`${prefix}${parts?.path ?? `line ${i}`}`, depth + 1, parts && parts.open, address, rowText(this.open, text))];
    });
    if (lines.total > MAX_LINES) rows.push(row(`${prefix}rest`, 1, null, start, rowText(this.open, [{ kind: "plain", text: `/* +${lines.total - MAX_LINES} lines */`, to: null }])));
    return [first, ...rows];
  }

  private isNew(key: string, text: VariableRow["text"]): boolean {
    const value = text.map(({ text }) => text).join("");
    this.now.set(key, value);
    const before = this.before.get(key);
    return before !== undefined && before !== value;
  }
}

/** A compiler that optimizes says from which instruction on a place is right, and one that does not gives one place for all the function. */
export const isAlwaysOnStack = ({ places }: DebugVariable) => places.some(({ range, place }) => range === null && (place.kind === "callFrame" || place.kind === "memory"));

/** The bytes of a variable that is not in memory, from the address 0. */
class PieceBytes {
  /** Why it has no value at all. */
  readonly missing: string | null;
  private readonly parts: { start: number; end: number; bytes: Uint8Array; missing: string | null }[] = [];

  constructor({ pieces }: PlaceValue & { kind: "pieces" }) {
    let start = 0;
    for (const piece of pieces) {
      this.parts.push({ start, end: start += piece.size, bytes: "bytes" in piece ? piece.bytes : new Uint8Array(), missing: "missing" in piece ? piece.missing : null });
    }
    const [first] = this.parts;
    this.missing = first && this.parts.every(({ missing }) => missing !== null) ? first.missing : null;
  }

  /** The bytes until the first one that is not known. */
  read(at: number, size: number): Uint8Array {
    const found: Uint8Array[] = [];
    const end = at + size;
    for (const part of this.parts) {
      if (part.end <= at || part.start >= end) continue;
      const bytes = part.bytes.subarray(Math.max(0, at - part.start), end - part.start);
      found.push(bytes);
      if (part.start + part.bytes.length < Math.min(end, part.end)) break;
    }
    return Buffer.concat(found);
  }

  missingAt(at: number): string | null {
    return this.parts.find(({ start, end }) => at >= start && at < end)?.missing ?? null;
  }
}
