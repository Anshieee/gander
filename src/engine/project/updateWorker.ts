import type { Folders } from "../storage/folders.ts";
import type { Project, ProjectFile } from "./project.ts";
import { type UpdatedFile, updateFile } from "./updateFile.ts";

export interface UpdateQuestion { project: Project; file: ProjectFile; folders: Folders }
/** What another thread can get. An open image has functions, so it stays here. */
export type UpdateAnswer = Omit<UpdatedFile, "image"> | { problem: string };

declare const self: Worker;

self.onmessage = async ({ data }: MessageEvent<UpdateQuestion>) => {
  self.postMessage(await update(data));
};

async function update({ project, file, folders }: UpdateQuestion): Promise<UpdateAnswer> {
  try {
    const result = await updateFile(project, file, file.path, folders);
    if ("problem" in result) return result;
    const { image: _, ...answer } = result;
    return answer;
  } catch (error) {
    // The file cannot be read. Anything else is a bug and keeps its trace.
    if (!(error instanceof Error && "code" in error)) throw error;
    return { problem: error.message };
  }
}
