// PROTOTYPE. Joins the two parts of the design: a queue that discovers code and
// publishes facts, and requests that compute on top of those facts.

import { type Flow, type FunctionTypes, type Signature, UNKNOWN, callGroups, librarySignatures, readFlow, sameSignature, solveGroup } from "./analysis.ts";
import { Evaluator, type Request } from "./evaluator.ts";
import type { Program } from "./macho.ts";

const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameTypes = (a: Map<number, FunctionTypes>, b: Map<number, FunctionTypes>) =>
  a.size === b.size && [...a].every(([fn, t]) => { const u = b.get(fn); return !!u && sameSignature(t.signature, u.signature) && sameBytes(t.evidence, u.evidence); });

export class Engine {
  readonly evaluator = new Evaluator();
  private readonly library: Map<number, Signature>;
  private readonly found = new Map<number, readonly number[]>(); // function -> call targets
  groups: number[][] = [];
  groupingMs = 0;

  constructor(readonly program: Program) { this.library = librarySignatures(program); }

  /** Which functions a function must be solved with. Empty until it is discovered. */
  readonly group = this.evaluator.fact<readonly number[]>([], sameList);
  readonly userSignature = this.evaluator.fact<Signature | null>(null);

  readonly flow = this.evaluator.request<Flow>((fn) => readFlow(this.program, fn), () => false);

  readonly groupTypes: Request<Map<number, FunctionTypes>> = this.evaluator.request<Map<number, FunctionTypes>>((leader) => {
    const members = this.evaluator.read(this.group, leader);
    return this.solve(members.length ? members : [leader]);
  }, sameTypes);

  readonly signature: Request<Signature> = this.evaluator.request<Signature>((fn) => {
    const known = this.library.get(fn);
    if (known) return known;
    const user = this.evaluator.read(this.userSignature, fn);
    if (user) return user;
    const members = this.evaluator.read(this.group, fn);
    if (!members.length) return UNKNOWN; // not discovered yet; the read above brings us back
    const result = this.evaluator.get(this.groupTypes, members[0]!).get(fn)!.signature;
    return result.some(Boolean) ? result : UNKNOWN;
  }, sameSignature);

  /** What the screen asks for. */
  types(fn: number): FunctionTypes {
    const members = this.evaluator.read(this.group, fn);
    return this.evaluator.get(this.groupTypes, members[0] ?? fn).get(fn)!;
  }

  private solve(members: readonly number[]) {
    return solveGroup(members, (fn) => this.evaluator.get(this.flow, fn), (fn) => this.evaluator.get(this.signature, fn), (fn) => this.evaluator.read(this.userSignature, fn));
  }

  /** Discovers all code: follows calls first, then uses the hints from the file. */
  *discover(batchSize: number | "doubling", hints: readonly number[] = this.program.starts): Generator<number> {
    const queue = [this.program.entry];
    const queued = new Set(queue);
    let nextHint = 0, inBatch = 0;
    for (;;) {
      let fn = queue.pop();
      while (fn === undefined && nextHint < hints.length) {
        const hint = hints[nextHint++]!;
        if (!queued.has(hint)) { queued.add(hint); fn = hint; }
      }
      if (fn === undefined) break;
      const { targets } = this.evaluator.get(this.flow, fn);
      this.found.set(fn, targets);
      for (const target of targets) if (!queued.has(target) && this.program.ends.has(target)) { queued.add(target); queue.push(target); }
      if (++inBatch === (batchSize === "doubling" ? Math.max(256, this.found.size >> 1) : batchSize)) { this.publishGroups(); inBatch = 0; yield this.found.size; }
    }
    if (inBatch) { this.publishGroups(); yield this.found.size; }
  }

  private publishGroups(): void {
    const start = performance.now();
    this.groups = callGroups(this.found.keys(), (fn) => this.found.get(fn));
    this.evaluator.publish((set) => { for (const group of this.groups) for (const fn of group) set(this.group, fn, group); });
    this.groupingMs += performance.now() - start;
  }

  setSignature(fn: number, value: Signature | null): void {
    this.evaluator.publish((set) => set(this.userSignature, fn, value));
  }

  /** Background work, callees first, so requests stay shallow. */
  solveAll(): void { for (const group of this.groups) this.evaluator.get(this.groupTypes, group[0]!); }
}

/** The same analysis with no evaluator: the speed baseline and the correct answer. */
export function solveFromScratch(program: Program, user: ReadonlyMap<number, Signature> = new Map()) {
  const library = librarySignatures(program);
  const flows = new Map(program.starts.map((fn) => [fn, readFlow(program, fn)]));
  const result = new Map<number, FunctionTypes>();
  for (const group of callGroups(program.starts, (fn) => flows.get(fn)?.targets)) {
    const outside = (fn: number) => library.get(fn) ?? user.get(fn) ?? result.get(fn)?.signature ?? UNKNOWN;
    for (const [fn, types] of solveGroup(group, (f) => flows.get(f)!, outside, (f) => user.get(f) ?? null)) result.set(fn, types);
  }
  return result;
}

export function differences(engine: Engine, expected: Map<number, FunctionTypes>): number {
  let count = 0;
  for (const [fn, types] of expected) {
    const got = engine.types(fn);
    if (!sameSignature(got.signature, types.signature) || !sameBytes(got.evidence, types.evidence)) count++;
  }
  return count;
}
