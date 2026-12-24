import { homedir } from "node:os";
import { join } from "node:path";

/** Where gander keeps its files. */
export interface Folders {
  /** The work of the user. */
  data: string;
  /** What gander can compute again. */
  cache: string;
}

/** The folders of the XDG standard, also on macOS. */
export const userFolders = (): Folders => ({
  data: join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "gander"),
  cache: join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "gander"),
});
