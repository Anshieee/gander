import type { RegisterValues } from "../../debugger/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { integerOf } from "../run/integers.ts";
import { REGISTERS } from "../run/liveValues.ts";

/** What an expression needs from the open file. */
export interface FileNames {
  find(name: string): Address | { problem: string };
  /** How many bytes the thing that starts there has. */
  sizeAt(at: Address): number | null;
  has(at: Address): boolean;
}

/** A process that is stopped. */
export interface Moment {
  registers: RegisterValues;
  read(at: Address, size: number): Promise<Uint8Array | null>;
  /** The process can have the open file at another address. null: it does not have it. */
  toProcess(at: Address): Address | null;
  /** How many times the process got to the places where the user wants to stop, with this one. */
  hit: number;
}

type Get<Value> = (moment: Moment) => Promise<Value | null>;
/** `get` gives null when the process does not have the memory. `constant`: the same in every process, except that the file can be at another address. */
export interface NumberPart { kind: "number"; text: string; get: Get<bigint>; constant: bigint | null; isName: boolean; hasSign: boolean; size: number; isRead: boolean }
interface TextPart { kind: "text"; text: string; get: Get<Buffer> }
interface TruthPart { kind: "truth"; text: string; get: Get<boolean> }
type Part = NumberPart | TextPart | TruthPart;

/** What the user wrote is wrong. */
class Mistake extends Error {}

const TOKEN = /\s*(?:(\d\w*)|([a-z_.$](?:[\w.$@]|::)*)|("(?:[^"\\]|\\.)*")|(&&|\|\||==|!=|<=|>=|[<>=&+*()[\]-]))/iy;
const LEVELS = [["||"], ["&&"], ["==", "!=", "<", ">", "<=", ">=", "contains", "="], ["&"], ["+", "-"], ["*"]];
const COMPARISONS: Record<string, (a: bigint, b: bigint) => boolean> = {
  "==": (a, b) => a === b, "!=": (a, b) => a !== b, "<": (a, b) => a < b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, ">=": (a, b) => a >= b,
};
const MIRRORED: Record<string, string> = { "<": ">", ">": "<", "<=": ">=", ">=": "<=" };
const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", "0": "\0" };
const PAGE = 4096n;
const MAX_TEXT = 4096;

/** Each name of a register, with the bytes of the 8 that it is. */
const PARTS = new Map<string, { whole: string; first: number; size: number }>([...REGISTERS, "rip"].flatMap((whole) => {
  const part = (name: string, size: number, first = 0) => [name, { whole, first, size }] as const;
  const short = whole.slice(1);
  if (whole === "rip") return [part(whole, 8)];
  if (/\d/.test(whole)) return [part(whole, 8), part(`${whole}d`, 4), part(`${whole}w`, 2), part(`${whole}b`, 1)];
  const bytes = short.endsWith("x") ? [part(`${short[0]}l`, 1), part(`${short[0]}h`, 1, 1)] : [part(`${short}l`, 1)];
  return [part(whole, 8), part(`e${short}`, 4), part(short, 2), ...bytes];
}));

/** Reads a number such as `rsp+0x10`, `u64[rdi+16]` or `table+rax*4`. */
export function parseNumber(text: string, names: FileNames): NumberPart | { problem: string } {
  return parse(text, names, (part, parser) => parser.number(part));
}

/** Reads a comparison such as `u32[rsp+8]!=0 && rdi>5`. */
export function parseTruth(text: string, names: FileNames): TruthPart | { problem: string } {
  return parse(text, names, (part) => (part.kind === "truth" ? part : fail(`${part.text} compares nothing`)));
}

/** Where the process has the memory at an address. The address of something in the file is the same thing in a process that moved it. */
export const placeOf = ({ constant, get }: NumberPart, names: FileNames): Get<bigint> => {
  const inFile = constant !== null && constant >= 0n && names.has(address(constant)) ? address(constant) : null;
  return inFile === null ? get : async ({ toProcess }) => toProcess(inFile);
};

function parse<Result>(text: string, names: FileNames, check: (part: Part, parser: Parser) => Result): Result | { problem: string } {
  try {
    const parser = new Parser(text, names);
    return check(parser.whole(), parser);
  } catch (error) {
    if (error instanceof Mistake) return { problem: error.message };
    throw error;
  }
}

function fail(why: string): never {
  throw new Mistake(why);
}

class Parser {
  private readonly tokens: { text: string; kind: "digits" | "word" | "string" | "sign"; start: number; end: number }[] = [];
  private at = 0;

  constructor(private readonly text: string, private readonly names: FileNames) {
    TOKEN.lastIndex = 0;
    const end = text.trimEnd().length;
    for (let start = 0; start < end; start = TOKEN.lastIndex) {
      const [whole, digits, word, string, sign] = TOKEN.exec(text) ?? fail(`gander does not understand ${text.slice(start)}`);
      const token = digits ?? word ?? string ?? sign!;
      this.tokens.push({ text: token, kind: digits ? "digits" : word ? "word" : string ? "string" : "sign", start: start + whole.length - token.length, end: TOKEN.lastIndex });
    }
  }

  whole(): Part {
    const part = this.level(0);
    return this.at < this.tokens.length ? fail(`gander does not understand ${this.text.slice(this.tokens[this.at]!.start)}`) : part;
  }

  number(part: Part): NumberPart {
    return part.kind === "number" ? part : fail(`${part.text} is not a number`);
  }

  /** The operators of a later level take their numbers first. As in Go and Python, `rdi&1==1` compares `rdi&1`. */
  private level(level: number): Part {
    if (level === LEVELS.length) return this.one();
    const start = this.at;
    let left = this.level(level + 1);
    while (LEVELS[level]!.includes(this.tokens[this.at]?.text ?? "")) {
      const operator = this.tokens[this.at++]!.text;
      if (this.tokens[this.at]?.kind === "string") left = this.compareText(left, operator, start);
      else {
        const right = this.level(level + 1);
        left = level < 2 ? this.join(left, operator, right, start) : level === 2 ? this.compare(left, operator, right, start) : this.calculate(left, operator, right, start);
      }
    }
    return left;
  }

  private join(left: Part, operator: string, right: Part, start: number): TruthPart {
    for (const { kind, text } of [left, right]) if (kind !== "truth") fail(`${text} compares nothing`);
    const [one, other] = [left as TruthPart, right as TruthPart];
    // What the process does not have is not true, but the other side of || can be.
    return { kind: "truth", text: this.since(start), get: async (moment) => {
      const first = await one.get(moment);
      if (first === (operator === "||")) return first;
      const second = await other.get(moment);
      return second === (operator === "||") ? second : first === null || second === null ? null : second;
    } };
  }

  private compare(left: Part, operator: string, right: Part, start: number): TruthPart {
    if (operator === "=") fail("= is not a comparison. Use ==");
    if (operator === "contains") fail(`${left.text} contains needs a text in quotes, such as text[rdi] contains "key"`);
    if (left.kind === "text" || right.kind === "text") fail(`${this.since(start)} needs a text in quotes, such as text[rdi]=="key"`);
    const [a, b] = [this.number(left), this.number(right)];
    if (a.constant !== null && b.constant !== null) {
      const name = [a, b].find(({ isName }) => isName);
      const size = name ? this.names.sizeAt(address(name.constant!)) : null;
      fail(`${this.since(start)} is always the same${name ? `, because ${name.text} is an address. Its value is ${[1, 2, 4, 8].includes(size ?? 0) ? `u${size! * 8}` : "u32"}[${name.text}]` : ""}`);
    }
    this.checkSign(a, operator, b);
    this.checkSign(b, MIRRORED[operator] ?? operator, a);
    return { kind: "truth", text: this.since(start), get: async (moment) => {
      const [one, other] = [await a.get(moment), await b.get(moment)];
      return one === null || other === null ? null : COMPARISONS[operator]!(one, other);
    } };
  }

  /** `edi<0` is never true, and nobody means that. */
  private checkSign(one: NumberPart, operator: string, { constant }: NumberPart): void {
    if (one.hasSign || constant === null || (constant >= 0n && !(constant === 0n && (operator === "<" || operator === ">=")))) return;
    fail(`${one.text} is never negative. ${/^u\d+\[/.test(one.text) && one.isRead ? `i${one.text.slice(1)}` : `signed(${one.text})`} can be`);
  }

  private compareText(left: Part, operator: string, start: number): TruthPart {
    const quoted = this.tokens[this.at++]!.text;
    if (left.kind !== "text") fail(`${left.text} is not a text. text[${left.text}] is the one at that address`);
    if (operator !== "==" && operator !== "!=" && operator !== "contains") fail(`${operator} does not compare texts. Use ==, != or contains`);
    const wanted = Buffer.concat(Array.from(quoted.slice(1, -1).matchAll(/\\x([0-9a-f]{2})|\\(.)|[^\\]+/gis), ([whole, code, letter]) => (code ? Buffer.from(code, "hex") : Buffer.from(letter ? ESCAPES[letter] ?? letter : whole))));
    return { kind: "truth", text: this.since(start), get: async (moment) => {
      const found = await (left as TextPart).get(moment);
      return found && (operator === "contains" ? found.includes(wanted) : found.equals(wanted) === (operator === "=="));
    } };
  }

  private calculate(left: Part, operator: string, right: Part, start: number): NumberPart {
    const [a, b] = [this.number(left), this.number(right)];
    const result = (one: bigint, other: bigint) => (operator === "+" ? one + other : operator === "-" ? one - other : operator === "*" ? one * other : one & other);
    return {
      kind: "number", text: this.since(start), size: 8, isRead: false, isName: a.isName || b.isName, constant: a.constant === null || b.constant === null ? null : result(a.constant, b.constant),
      hasSign: operator === "-" || (operator === "&" ? a.hasSign && b.hasSign : a.hasSign || b.hasSign),
      get: async (moment) => {
        const [one, other] = [await a.get(moment), await b.get(moment)];
        return one === null || other === null ? null : result(one, other);
      },
    };
  }

  private one(): Part {
    const start = this.at;
    const token = this.tokens[this.at++] ?? fail(`something is missing at the end of ${this.text}`);
    const { text, kind } = token;
    const number = { kind: "number", text, constant: null, isName: false, hasSign: false, size: 8, isRead: false } as const;
    if (kind === "string") fail(`${text} has to go at the right of a text, as in text[rdi]==${text}`);
    if (kind === "digits") {
      if (!/^(?:0x[0-9a-f]+|\d+)$/i.test(text)) fail(`${text} is not a number. A hexadecimal one starts with 0x`);
      const value = BigInt(text);
      return { ...number, constant: value, get: async () => value };
    }
    if (text === "-") {
      const of = this.number(this.one());
      return { ...of, text: this.since(start), constant: of.constant === null ? null : -of.constant, hasSign: true, isRead: false, get: async (moment) => { const value = await of.get(moment); return value === null ? null : -value; } };
    }
    if (text === "(") {
      const inside = this.level(0);
      this.close(")");
      return { ...inside, text: this.since(start) };
    }
    if (kind !== "word") fail(`gander does not understand ${this.text.slice(token.start)}`);
    const next = this.tokens[this.at]?.text;
    const [, sign, bits] = /^([ui])(8|16|32|64)$/.exec(text) ?? [];
    if (next === "[" && (bits !== undefined || text === "text")) return this.readAt(start, bits === undefined ? null : { size: Number(bits) / 8, hasSign: sign === "i" });
    if (next === "(" && (bits !== undefined || text === "text")) fail(`${text} reads memory, and it needs brackets: ${text}[rdi] is what is at the address in rdi. The lower half of rdi is edi`);
    if (next === "[") fail(`${text} is not something that reads memory. It can be u8, u16, u32, u64, i8, i16, i32, i64 or text`);
    if (next === "(" && text === "signed") {
      this.at++;
      const of = this.number(this.level(0));
      this.close(")");
      return { ...of, text: this.since(start), hasSign: true, isRead: false, get: async (moment) => { const value = await of.get(moment); return value === null ? null : BigInt.asIntN(of.size * 8, value); } };
    }
    if (text === "hit") return { ...number, get: async ({ hit }) => BigInt(hit) };
    const register = PARTS.get(text.toLowerCase());
    if (register) return { ...number, size: register.size, get: async ({ registers }) => integerOf(registers.get(register.whole)!.subarray(register.first, register.first + register.size)) };
    const found = this.names.find(text);
    if (typeof found === "object") fail(found.problem);
    const at = found as Address;
    return { ...number, constant: at, isName: true, get: async ({ toProcess }) => toProcess(at) };
  }

  /** `type` null: a text. */
  private readAt(start: number, type: { size: number; hasSign: boolean } | null): Part {
    this.at++;
    const place = placeOf(this.number(this.level(0)), this.names);
    this.close("]");
    const get = async (moment: Moment) => {
      const at = await place(moment);
      return at === null ? null : address(BigInt.asUintN(64, at));
    };
    const text = this.since(start);
    if (type === null) return { kind: "text", text, get: async (moment) => { const at = await get(moment); return at === null ? null : readText(moment, at); } };
    return { kind: "number", text, constant: null, isName: false, isRead: true, ...type, get: async (moment) => {
      const at = await get(moment);
      const bytes = at === null ? null : await moment.read(at, type.size);
      return bytes && (type.hasSign ? BigInt.asIntN(type.size * 8, integerOf(bytes)) : integerOf(bytes));
    } };
  }

  private close(what: string): void {
    if (this.tokens[this.at++]?.text !== what) fail(`${what} is missing in ${this.text}`);
  }

  private since(first: number): string {
    return this.text.slice(this.tokens[first]!.start, this.tokens[this.at - 1]!.end);
  }
}

/** The bytes until a zero. The memory can end in the page after it, so it goes one page at a time. */
async function readText({ read }: Moment, start: Address): Promise<Buffer | null> {
  const parts: Uint8Array[] = [];
  for (let at = start, size = 0; size < MAX_TEXT;) {
    const length = Math.min(Number(PAGE - (at % PAGE)), MAX_TEXT - size);
    const bytes = await read(at, length);
    if (bytes === null) return size === 0 ? null : Buffer.concat(parts);
    const end = bytes.indexOf(0);
    parts.push(end < 0 ? bytes : bytes.subarray(0, end));
    if (end >= 0) break;
    size += length;
    at = address(at + BigInt(length));
  }
  return Buffer.concat(parts);
}
