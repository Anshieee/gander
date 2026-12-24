import { lstat, readlink } from "node:fs/promises";
import { join } from "node:path";

/** Links that go in a circle never end. Linux has the same limit. */
const MAX_LINKS = 40;

/**
 * The file that a path in a folder leads to, when the folder is the root of a system. A link to
 * `/lib/libc.so.6` then stays in the folder, and does not lead to the libc of this computer.
 * null: there is no such file.
 */
export async function resolveInside(root: string, path: string): Promise<string | null> {
  const left = path.split("/").reverse();
  let at: string[] = [];
  let links = 0;
  while (left.length > 0) {
    const part = left.pop()!;
    if (part === "" || part === ".") continue;
    if (part === "..") {
      at.pop();
      continue;
    }
    const next = join(root, ...at, part);
    const found = await lstat(next).catch(() => null); // such as a link to a file that is not there
    if (!found) return null;
    if (!found.isSymbolicLink()) {
      at.push(part);
      continue;
    }
    if (++links > MAX_LINKS) return null;
    const target = await readlink(next);
    if (target.startsWith("/")) at = [];
    left.push(...target.split("/").reverse());
  }
  return join(root, ...at);
}
