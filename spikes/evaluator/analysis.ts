// PROTOTYPE. A small type analysis, real enough to give the evaluator real work.
//
// The type of a value is a set of evidence bits. Bits are only ever added, so
// solving always ends, and the result does not depend on the order.

import type { Program } from "./macho.ts";

export const INT = 1, PTR = 2, CHARS = 4 | PTR, FILE = 8 | PTR, SIZE = 16 | INT;

/** Evidence for x0..x7 as parameters, then for the returned x0. */
export type Signature = readonly number[];
export const UNKNOWN: Signature = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const signature = (result: number, ...params: number[]): Signature => [...params, ...UNKNOWN].slice(0, 8).concat(result);

const LIBRARY: Record<string, Signature> = {
  _malloc: signature(PTR, SIZE), _calloc: signature(PTR, SIZE, SIZE), _realloc: signature(PTR, PTR, SIZE), _free: signature(0, PTR),
  _strlen: signature(SIZE, CHARS), _strcmp: signature(INT, CHARS, CHARS), _strncmp: signature(INT, CHARS, CHARS, SIZE),
  _strchr: signature(CHARS, CHARS, INT), _strdup: signature(CHARS, CHARS), _getenv: signature(CHARS, CHARS),
  _memcpy: signature(PTR, PTR, PTR, SIZE), _memmove: signature(PTR, PTR, PTR, SIZE), _memset: signature(PTR, PTR, INT, SIZE),
  _memcmp: signature(INT, PTR, PTR, SIZE), _bzero: signature(0, PTR, SIZE),
  _fopen: signature(FILE, CHARS, CHARS), _fclose: signature(INT, FILE), _fwrite: signature(SIZE, PTR, SIZE, SIZE, FILE),
  __Znwm: signature(PTR, SIZE), __ZdlPv: signature(0, PTR), __ZdlPvm: signature(0, PTR, SIZE),
};

export function librarySignatures(program: Program): Map<number, Signature> {
  return new Map([...program.imports].map(([stub, name]) => [stub, LIBRARY[name] ?? UNKNOWN]));
}

/** What one function does with its values. Knows nothing about other functions. */
export interface Flow {
  evidence: Uint8Array; // by value; values 0..7 are the parameters
  calls: Int32Array; // 9 per call: the values in x0..x7, then the returned value
  targets: number[]; // one per call
  returns: number[]; // values that may be in x0 at a return
}

export function readFlow(program: Program, start: number): Flow {
  const { code, codeStart } = program;
  const first = (start - codeStart) / 4;
  const last = (program.ends.get(start)! - codeStart) / 4;
  const signed = (value: number, bits: number) => (value << (32 - bits)) >> (32 - bits);
  const branchTarget = (word: number, i: number): number | null => {
    if ((word & 0x7c000000) >>> 0 === 0x14000000) return i + signed(word, 26);
    if ((word & 0xff000000) >>> 0 === 0x54000000 || (word & 0x7e000000) >>> 0 === 0x34000000) return i + signed(word >>> 5, 19);
    if ((word & 0x7e000000) >>> 0 === 0x36000000) return i + signed(word >>> 5, 14);
    return null;
  };

  const joins = new Set<number>();
  for (let i = first; i < last; i++) {
    const target = branchTarget(code[i]!, i);
    if (target !== null && target >= first && target < last) joins.add(target);
  }

  const evidence: number[] = new Array(8).fill(0);
  const fresh = () => evidence.push(0) - 1;
  const regs = new Int32Array(32);
  const resetAll = () => { for (let r = 0; r < 32; r++) regs[r] = fresh(); };
  for (let r = 0; r < 32; r++) regs[r] = r < 8 ? r : fresh();
  const calls: number[] = [], targets: number[] = [], returns: number[] = [];
  const call = (target: number) => {
    for (let r = 0; r < 8; r++) calls.push(regs[r]!);
    for (let r = 0; r < 19; r++) regs[r] = fresh();
    regs[30] = fresh();
    calls.push(regs[0]!);
    targets.push(target);
  };

  for (let i = first; i < last; i++) {
    if (joins.has(i)) resetAll();
    const word = code[i]!;
    const rd = word & 31, rn = (word >>> 5) & 31;
    if (((word >>> 26) & 7) === 5) { // branches and system
      const target = branchTarget(word, i);
      const link = (word >>> 26) === 0x25;
      const jump = (word >>> 26) === 0x05;
      if (link) call(codeStart + target! * 4);
      else if (jump) {
        if (target! < first || target! >= last) { call(codeStart + target! * 4); returns.push(regs[0]!); } // tail call
        resetAll();
      } else if ((word & 0xfe000000) >>> 0 === 0xd6000000) {
        const kind = (word >>> 21) & 3;
        if (kind === 1) { for (let r = 0; r < 19; r++) regs[r] = fresh(); regs[30] = fresh(); }
        else { if (kind === 2) returns.push(regs[0]!); resetAll(); }
      } else regs[rd] = fresh(); // may be mrs
      continue;
    }
    if ((word & 0x0a000000) === 0x08000000) { // loads and stores
      const kind = (word >>> 27) & 7, vector = (word >>> 26) & 1;
      if (kind !== 3 && rn !== 31) evidence[regs[rn]!]! |= PTR;
      const rt2 = (word >>> 10) & 31, rs = (word >>> 16) & 31;
      const pair = kind === 5, single = kind === 7;
      const unscaled = single && !((word >>> 24) & 1);
      const load = pair ? (word >>> 22) & 1 : single ? (word >>> 22) & 3 || (unscaled && (word >>> 21) & 1) : 1;
      if (load && !vector) { regs[rd] = fresh(); if (pair) regs[rt2] = fresh(); }
      if (!pair && !single && kind !== 3) { regs[rt2] = fresh(); regs[rs] = fresh(); }
      if (unscaled && (word >>> 21) & 1) regs[rs] = fresh();
      const writeback = pair ? (word >>> 23) & 1 : unscaled && !((word >>> 21) & 1) && (word >>> 10) & 1;
      if (writeback && rn !== 31) regs[rn] = fresh();
      continue;
    }
    if ((word & 0xffe0ffe0) >>> 0 === 0xaa0003e0) { // mov xd, xm: the same value in two registers
      const rm = (word >>> 16) & 31;
      regs[rd] = rm === 31 ? fresh() : regs[rm]!;
      continue;
    }
    if ((word & 0x7f000000) === 0x1b000000) { // multiply: both operands are integers
      if (rn !== 31) evidence[regs[rn]!]! |= INT;
      const rm = (word >>> 16) & 31;
      if (rm !== 31) evidence[regs[rm]!]! |= INT;
    }
    regs[rd] = fresh();
  }
  return { evidence: Uint8Array.from(evidence), calls: Int32Array.from(calls), targets, returns };
}

export interface FunctionTypes { evidence: Uint8Array; signature: Signature }

/** Solves functions that call each other, together, until nothing changes. */
export function solveGroup(
  members: readonly number[],
  flowOf: (fn: number) => Flow,
  outside: (fn: number) => Signature,
  fixed: (fn: number) => Signature | null,
): Map<number, FunctionTypes> {
  const result = new Map<number, FunctionTypes>();
  for (const fn of members) result.set(fn, { evidence: flowOf(fn).evidence.slice(), signature: fixed(fn) ?? UNKNOWN });
  for (let changed = true; changed;) {
    changed = false;
    for (const fn of members) {
      const { calls, targets, returns } = flowOf(fn);
      const types = result.get(fn)!;
      const { evidence } = types;
      for (let c = 0; c < targets.length; c++) {
        const callee = result.get(targets[c]!)?.signature ?? outside(targets[c]!);
        if (callee === UNKNOWN) continue;
        for (let k = 0; k < 9; k++) evidence[calls[c * 9 + k]!]! |= callee[k]!;
      }
      if (fixed(fn)) continue;
      const next: number[] = Array.from(evidence.subarray(0, 8));
      next.push(returns.reduce((all, value) => all | evidence[value]!, 0));
      if (!sameSignature(next, types.signature)) { types.signature = next; changed = true; }
    }
    if (members.length === 1 && !flowOf(members[0]!).targets.includes(members[0]!)) break;
  }
  return result;
}

export const sameSignature = (a: Signature, b: Signature) => a === b || a.every((bits, i) => bits === b[i]);

/** Strongly connected components, callees first. */
export function callGroups(functions: Iterable<number>, targetsOf: (fn: number) => readonly number[] | undefined): number[][] {
  const index = new Map<number, number>(), low = new Map<number, number>(), open = new Set<number>();
  const stack: number[] = [], groups: number[][] = [];
  for (const root of functions) {
    if (index.has(root)) continue;
    const work: { fn: number; targets: readonly number[]; next: number }[] = [];
    const enter = (fn: number) => {
      index.set(fn, index.size); low.set(fn, index.get(fn)!);
      stack.push(fn); open.add(fn);
      work.push({ fn, targets: targetsOf(fn)!, next: 0 });
    };
    enter(root);
    while (work.length) {
      const top = work.at(-1)!;
      if (top.next < top.targets.length) {
        const target = top.targets[top.next++]!;
        if (!targetsOf(target)) continue;
        if (!index.has(target)) enter(target);
        else if (open.has(target)) low.set(top.fn, Math.min(low.get(top.fn)!, index.get(target)!));
        continue;
      }
      work.pop();
      const parent = work.at(-1);
      if (parent) low.set(parent.fn, Math.min(low.get(parent.fn)!, low.get(top.fn)!));
      if (low.get(top.fn) !== index.get(top.fn)) continue;
      const group: number[] = [];
      let fn: number;
      do { fn = stack.pop()!; open.delete(fn); group.push(fn); } while (fn !== top.fn);
      groups.push(group.sort((a, b) => a - b));
    }
  }
  return groups;
}
