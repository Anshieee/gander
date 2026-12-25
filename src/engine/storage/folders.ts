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

/** The edits of a file that is in no project. `hash`: the one of the file. */
export const editsOutside = ({ data }: Folders, hash: string) => join(data, `${hash}.db`);
