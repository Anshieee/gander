// PROTOTYPE. Throwaway code that answers a question; see README.md.
//
// A request evaluator in the style of Swift and of Rust's query system:
// memoized requests, recorded dependencies, and a revision number that goes up
// when a fact changes. A stale result is only recomputed if one of the results
// it read really changed.

interface Cell<V = unknown> {
  value: V | undefined;
  changedAt: number;
  verifiedAt: number; // 0 = never computed
  deps: Cell[] | null; // null = fact
  compute: (() => V) | null;
  equal: (a: V, b: V) => boolean;
  running: boolean;
  lastReader: Cell | null; // cheap duplicate check for deps
}

export interface Fact<V> { cells: Map<number, Cell<V>>; initial: V; equal: (a: V, b: V) => boolean }
export interface Request<V> {
  cells: Map<number, Cell<V>>;
  run: (key: number) => V;
  equal: (a: V, b: V) => boolean;
  runs: number;
}

export class Evaluator {
  revision = 1;
  checks = 0;
  maxDepth = 0;
  private depth = 0;
  private reader: Cell | null = null;
  /** Test switch: reads of this fact or request are not recorded, as a bug would do. */
  forget: unknown = null;

  fact<V>(initial: V, equal: (a: V, b: V) => boolean = Object.is): Fact<V> {
    return { cells: new Map(), initial, equal };
  }

  request<V>(run: (key: number) => V, equal: (a: V, b: V) => boolean = Object.is): Request<V> {
    return { cells: new Map(), run, equal, runs: 0 };
  }

  /** Publishes facts together: one new revision, however many facts change. */
  publish(write: (set: <V>(fact: Fact<V>, key: number, value: V) => void) => void): void {
    if (this.reader) throw new Error("a request must not publish facts");
    const next = this.revision + 1;
    write((fact, key, value) => {
      const cell = this.factCell(fact, key);
      if (fact.equal(cell.value as typeof value, value)) return;
      cell.value = value;
      cell.changedAt = next;
    });
    this.revision = next;
  }

  read<V>(fact: Fact<V>, key: number): V {
    const cell = this.factCell(fact, key);
    if (this.forget !== fact) this.record(cell as Cell);
    return cell.value as V;
  }

  get<V>(request: Request<V>, key: number): V {
    let cell = request.cells.get(key);
    if (!cell) {
      cell = {
        value: undefined, changedAt: 0, verifiedAt: 0, deps: [], equal: request.equal, running: false, lastReader: null,
        compute: () => { request.runs++; return request.run(key); },
      };
      request.cells.set(key, cell);
    }
    this.refresh(cell as Cell);
    if (this.forget !== request) this.record(cell as Cell);
    return cell.value as V;
  }

  private factCell<V>(fact: Fact<V>, key: number): Cell<V> {
    let cell = fact.cells.get(key);
    if (!cell) {
      cell = { value: fact.initial, changedAt: 0, verifiedAt: 0, deps: null, compute: null, equal: fact.equal, running: false, lastReader: null };
      fact.cells.set(key, cell);
    }
    return cell;
  }

  private record(cell: Cell): void {
    const reader = this.reader;
    if (!reader || cell.lastReader === reader) return;
    cell.lastReader = reader;
    reader.deps!.push(cell);
  }

  private refresh(cell: Cell): void {
    if (cell.deps === null || cell.verifiedAt === this.revision) return;
    if (cell.running) throw new Error("cycle between requests");
    this.checks++;
    if (++this.depth > this.maxDepth) this.maxDepth = this.depth;
    cell.running = true;
    try {
      if (cell.verifiedAt === 0 || this.anyChanged(cell)) this.compute(cell);
      cell.verifiedAt = this.revision;
    } finally {
      cell.running = false;
      this.depth--;
    }
  }

  private anyChanged(cell: Cell): boolean {
    for (const dep of cell.deps!) {
      this.refresh(dep);
      if (dep.changedAt > cell.verifiedAt) return true;
    }
    return false;
  }

  private compute(cell: Cell): void {
    // Another cell may have read a dep since; clear our marks so deps are recorded again.
    for (const dep of cell.deps!) if (dep.lastReader === cell) dep.lastReader = null;
    cell.deps = [];
    const outer = this.reader;
    this.reader = cell;
    try {
      const value = cell.compute!();
      if (cell.verifiedAt === 0 || !cell.equal(cell.value, value)) {
        cell.value = value;
        cell.changedAt = this.revision;
      }
    } finally {
      this.reader = outer;
    }
  }
}
