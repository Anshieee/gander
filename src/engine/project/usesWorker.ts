import type { Diagnostic } from "../../shared/index.ts";
import { type StackView, useView } from "../session/stackViews.ts";
import type { Folders } from "../storage/folders.ts";
import type { Location } from "./linkScope.ts";
import type { Project } from "./project.ts";
import { findLocationUses } from "./projectUses.ts";

export interface UsesQuestion { project: Project; location: Location; folders: Folders }
/** `diagnostics`: what it could not read, when it ends. */
export type UsesAnswer = { kind: "found"; view: StackView } | { kind: "end"; diagnostics: readonly Diagnostic[] };

declare const self: Worker;

self.onmessage = async ({ data: { project, location, folders } }: MessageEvent<UsesQuestion>) => {
  const answer = (message: UsesAnswer) => self.postMessage(message);
  try {
    const diagnostics = await findLocationUses(project, location, folders, (uses) => {
      if (uses.uses.length > 0) answer({ kind: "found", view: useView(uses, project.folder) });
    });
    answer({ kind: "end", diagnostics });
  } catch (error) {
    // A file cannot be read. Anything else is a bug and keeps its trace.
    if (!(error instanceof Error && "code" in error)) throw error;
    answer({ kind: "end", diagnostics: [{ part: location.path, problem: error.message }] });
  }
};
