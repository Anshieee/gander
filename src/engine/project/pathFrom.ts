import { relative } from "node:path";

/** A path as a project writes it: relative when it is inside, so that the folder can move to another place. `root`: null when there is no project. */
export function pathFrom(root: string | null, path: string): string {
  const inside = root === null ? ".." : relative(root, path) || ".";
  return inside === ".." || inside.startsWith("../") ? path : inside;
}

/** A path as the user reads it, and writes it again. A file next to the project is `../root/bin/httpd`, when that is shorter than the whole path. */
export function shortPath(folder: string, path: string): string {
  const short = relative(folder, path) || ".";
  return short.length < path.length ? short : path;
}
