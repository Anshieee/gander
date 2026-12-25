import { join } from "node:path";
import type { SavedTables } from "../../loaders/index.ts";
import { readFlatFile, writeFlatFile } from "./flatFile.ts";

/** What the debug information of a program says, in the cache. `name`: with the hash of the program. */
export function debugFile(folder: string, name: string): SavedTables {
  const path = join(folder, `${name}.debug`);
  return {
    read: (version) => readFlatFile(path, version),
    write: (version, tables) => writeFlatFile(path, version, tables),
  };
}
