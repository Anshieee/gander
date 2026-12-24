/** How long code can take to stop, in milliseconds. */
const MAX_WAIT = 2000;

/** The user asked to stop the code that runs. Not every server can do it. */
export class Stopping {
  /** It had enough time, and it still runs. */
  isStuck = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** `say`: runs when the code does not stop in time. */
  wait(say: () => void): void {
    this.timer ??= setTimeout(() => {
      this.isStuck = true;
      say();
    }, MAX_WAIT);
  }

  /** The code does not run now. */
  end(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.isStuck = false;
  }
}
