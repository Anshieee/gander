import type { Connected, Stop, Target } from "../../debugger/index.ts";
import { INTERRUPT } from "./signals.ts";

/** What the user asked to stop, which must also work while the process is stopped for a moment. */
export class Interruption {
  /** The user asked, and did not tell the process to go on after it. */
  isAsked = false;
  /** QEMU stops with the signal of `int3`, and it did not come yet. */
  private isTrapComing = false;

  constructor(private readonly target: Target, private readonly connected: Connected) {}

  ask(): void {
    this.isAsked = true;
    this.isTrapComing = this.connected.interrupt !== null;
    if (this.connected.interrupt) this.connected.interrupt();
    else this.target.interrupt();
  }

  /** The program can also get the signal of ctrl+c when nobody asked here, from another one or from itself. */
  explain(stop: Stop): Stop {
    return stop.reason.kind === "interrupted" && !this.isAsked ? { ...stop, reason: { kind: "signal", signal: INTERRUPT } } : stop;
  }

  /** The process stopped with the signal of `int3`. true: it is the one that `ask` sent. */
  takeTrap(): boolean {
    const isOwn = this.isTrapComing;
    this.isTrapComing = false;
    return isOwn;
  }
}
