import type { DebugSession } from "./debugSession.ts";

/** Runs all the processes of a program at the same time, and gives what happens to each one. `run`: runs one until its next stop. */
export class Processes<Stop> {
  /** Those that did not end. null: it is stopped. */
  private readonly alive = new Map<DebugSession, Promise<Stop> | null>();
  private readonly ready: { process: DebugSession; stop: Stop }[] = [];
  private wake: (() => void) | null = null;
  private isInterrupted = false;
  /** Those that the program made and are not ready. */
  private coming = 0;
  /** The program made another one at some moment. */
  hasMany = false;

  constructor(readonly first: DebugSession, private readonly run: (process: DebugSession) => Promise<Stop>) {
    this.alive.set(first, null);
    first.onFork((made) => this.add(made));
  }

  /** The next stop of any of them. Those that are stopped go on first. null: all of them ended. */
  async next(): Promise<{ process: DebugSession; stop: Stop } | null> {
    for (const [process, stop] of this.alive) if (stop === null) this.goOn(process);
    while (this.ready.length === 0) {
      if (this.alive.size + this.coming === 0) return null;
      await new Promise<void>((resolve) => { this.wake = resolve; });
    }
    const next = this.ready.shift()!;
    this.alive.set(next.process, null);
    return next;
  }

  ended(process: DebugSession): void {
    this.alive.delete(process);
  }

  interrupt(): void {
    this.isInterrupted = true;
    for (const [process, stop] of this.alive) if (stop !== null) process.interrupt();
  }

  /** The next stop of each one that runs now. */
  others(): Promise<{ process: DebugSession; stop: Stop }[]> {
    return Promise.all([...this.alive].flatMap(([process, stop]) => (stop === null ? [] : [stop.then((stop) => ({ process, stop }))])));
  }

  /** How many stops their conditions did not want, of those that did not end. */
  get skipped(): number {
    return [...this.alive.keys()].reduce((sum, { skipped }) => sum + skipped, 0);
  }

  /** Ends all of them. The first one is the last, because its connection has the others. */
  async stop(): Promise<void> {
    await Promise.all([...this.alive.keys()].filter((process) => process !== this.first).map((process) => process.stop()));
    await this.first.stop();
  }

  private async add(coming: Promise<DebugSession | null>): Promise<void> {
    this.hasMany = true;
    this.coming++;
    const made = await coming;
    this.coming--;
    if (made !== null) {
      this.goOn(made);
      if (this.isInterrupted) made.interrupt();
    }
    this.wake?.();
  }

  private goOn(process: DebugSession): void {
    this.alive.set(process, this.run(process).then((stop) => {
      this.ready.push({ process, stop });
      this.wake?.();
      return stop;
    }));
  }
}
