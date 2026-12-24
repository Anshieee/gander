import type { Image } from "../../loaders/index.ts";
import type { Row } from "../output.ts";

export interface Input { image: Image; bytes: Uint8Array; args: readonly string[] }

/** A command that cannot answer, for example because a name does not exist. */
export interface Problem { problem: string }

export interface Command {
  summary: string;
  /** What comes after the file, for the help. */
  args?: string;
  run(input: Input): Row[] | Promise<Row[] | Problem>;
}
