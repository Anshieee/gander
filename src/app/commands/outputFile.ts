import { closeSync, openSync, writeFileSync } from "node:fs";

/** A file that gets bytes as they come, because a program can write more than fits in memory. A run that never starts leaves the old file as it was. */
export class OutputFile {
  private file: number | null = null;
  private size = 0;
  private error: Error | null = null;

  constructor(readonly path: string) {}

  /** After an error the program goes on, and `close` says it. */
  add = (bytes: Uint8Array): void => {
    if (this.error !== null) return;
    try {
      writeFileSync((this.file ??= openSync(this.path, "w")), bytes);
      this.size += bytes.length;
    } catch (error) {
      this.error = error as Error;
    }
  };

  /** Gives how many bytes the file has. */
  close(): number {
    this.add(new Uint8Array()); // a program that wrote nothing leaves an empty file
    if (this.file !== null) closeSync(this.file);
    if (this.error !== null) throw this.error;
    return this.size;
  }
}
