import type { Author, Edits, HeaderOptions, LinkScope, OpenImage } from "../../engine/index.ts";
import type { Image } from "../../loaders/index.ts";
import type { Row, Rows } from "../output.ts";

/** A command that cannot answer, for example because a name does not exist. */
export interface Problem { problem: string }

interface Help {
  summary: string;
  /** What comes after the file. */
  args?: string;
}

/** A command that only needs what the loader reads, so it is fast on a large file. */
export interface ImageCommand extends Help { needs: "image"; run(image: Image): Row[] }

/** `libraries`: the files and folders where they can be. `headers`: how to read one. */
export interface FileOptions { path: string; libraries: readonly string[]; headers: HeaderOptions }

/** A command that needs the functions of the file and its debug information. */
export interface CodeCommand extends Help { needs: "code"; run(opened: OpenImage, args: readonly string[], author: Author, options: FileOptions): Rows | Problem | Promise<Rows | Problem> }

/** `results`: such as `getpid=5`, for the imports that gander does not know. `settings`: such as `count=3`, for what is in the image. */
export interface RunOptions { seconds: number; results: readonly string[]; settings: readonly string[] }

/** A command that runs code of the file, in the emulator. */
export interface RunCommand extends Help { needs: "emulator"; run(opened: OpenImage, args: readonly string[], options: RunOptions): Promise<Row[] | Problem> }

/** A command that needs the libraries of the file. */
export interface LinkCommand extends Help { needs: "libraries"; run(image: Image, scope: LinkScope): Row[] }

/** A command that only needs what the user and agents wrote. */
export interface EditCommand extends Help { needs: "edits"; run(edits: Edits, author: Author): Row[] | Problem }

export type Command = ImageCommand | CodeCommand | RunCommand | LinkCommand | EditCommand;
