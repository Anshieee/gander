/** How many letters to keep. */
const MAX_LETTERS = 4096;

/** The end of what a command wrote, which is what gdbserver and the program say. */
export class Output {
  text = "";
  /** How many bytes there were, when `text` only has the end of them. null: it has all. */
  cutFrom: number | null = null;
  private size = 0;
  private decoder = new TextDecoder();

  add(bytes: Uint8Array): void {
    const all = this.text + this.decoder.decode(bytes, { stream: true });
    this.size += bytes.length;
    this.text = all.slice(-MAX_LETTERS);
    if (all.length > MAX_LETTERS || this.cutFrom !== null) this.cutFrom = this.size;
  }

  /** What comes next is of somebody else. */
  startAgain(): void {
    this.text = "";
    this.cutFrom = null;
    this.size = 0;
    this.decoder = new TextDecoder();
  }
}
