import { relative } from "node:path";

/** A path as a project writes it: relative when it is inside, so that the folder can move to another place. `root`: null when there is no project. */
export function pathFrom(root: string | null, path: string): string {
  const inside = root === null ? ".." : relative(root, path) || ".";
  return inside === ".." || inside.startsWith("../") ? path : inside;
}
