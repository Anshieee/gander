import type { Diagnostic } from "../../shared/index.ts";
import type { StackView } from "../session/stackViews.ts";
import type { Folders } from "../storage/folders.ts";
import type { Location } from "./linkScope.ts";
import type { Project } from "./project.ts";
import type { UsesAnswer, UsesQuestion } from "./usesWorker.ts";

/** Gives the uses in one file. */
type OnFound = (view: StackView) => void;
/** `end`: what it could not read. It never comes after `stop`. */
export interface UsesSearch { end: Promise<readonly Diagnostic[]>; stop(): void }

/** Does `findLocationUses` in another thread, because it can take many seconds and the screen must answer. It does not keep the program alive. */
export function startFindUses(project: Project, location: Location, folders: Folders, onFound: OnFound): UsesSearch {
  const worker = new Worker(new URL("./usesWorker.ts", import.meta.url), { ref: false });
  const { promise, resolve, reject } = Promise.withResolvers<readonly Diagnostic[]>();
  let stopped = false;
  worker.onmessage = ({ data }: MessageEvent<UsesAnswer>) => {
    if (stopped) return; // it was on its way
    if (data.kind === "found") return onFound(data.view);
    worker.terminate();
    resolve(data.diagnostics);
  };
  worker.onerror = ({ message }) => reject(new Error(message));
  worker.postMessage({ project, location, folders } satisfies UsesQuestion);
  return { end: promise, stop() { stopped = true; worker.terminate(); } };
}
