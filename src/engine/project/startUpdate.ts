import type { Folders } from "../storage/folders.ts";
import type { Project, ProjectFile } from "./project.ts";
import type { UpdateAnswer, UpdateQuestion } from "./updateWorker.ts";

/** Does `updateFile` in another thread, because it can take many seconds and the screen must answer. It does not keep the program alive. */
export function startUpdate(project: Project, file: ProjectFile, folders: Folders): Promise<UpdateAnswer> {
  const worker = new Worker(new URL("./updateWorker.ts", import.meta.url), { ref: false });
  const { promise, resolve, reject } = Promise.withResolvers<UpdateAnswer>();
  worker.onmessage = ({ data }: MessageEvent<UpdateAnswer>) => resolve(data);
  worker.onerror = ({ message }) => reject(new Error(message));
  worker.postMessage({ project, file, folders } satisfies UpdateQuestion);
  return promise.finally(() => worker.terminate());
}
