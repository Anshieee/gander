import type { Author, Edits, OpenImage } from "../../engine/index.ts";
import type { Image } from "../../loaders/index.ts";
import type { Row } from "../output.ts";

/** A command that cannot answer, for example because a name does not exist. */
export interface Problem { problem: string }

interface Help {
  summary: string;
  /** What comes after the file. */
  args?: string;
}

/** A command that only needs what the loader reads, so it is fast on a large file. */
export interface ImageCommand extends Help { needs: "image"; run(image: Image): Row[] }

/** A command that needs the functions of the file and its debug information. */
export interface CodeCommand extends Help { needs: "code"; run(opened: OpenImage, args: readonly string[], author: Author): Row[] | Problem }

/** A command that only needs what the user and agents wrote. */
export interface EditCommand extends Help { needs: "edits"; run(edits: Edits, author: Author): Row[] | Problem }

export type Command = ImageCommand | CodeCommand | EditCommand;
