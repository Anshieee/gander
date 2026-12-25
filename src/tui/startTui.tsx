import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { resolve } from "node:path";
import { type Project as SavedOnDisk, readProject, startEngine, userFolders, writeProject } from "../engine/index.ts";
import { App } from "./App.tsx";
import { OwnProject } from "./model/ownProject.ts";
import { MAX_MEMORY, Project } from "./model/project.ts";
import { FilePicker } from "./omnibox/FilePicker.tsx";

/**
 * Shows a file and the libraries that are in some places, a crash of it when there is a log, and a process of it when there is a
 * gdbserver, until the user quits. `onDisk`: the project of the user, with its edits. `path`: null lets the user choose one of its
 * files. It throws when the engine has a bug.
 */
export async function startTui({ path, places, crashLog, server, onDisk }: Screen): Promise<void> {
  const folders = userFolders();
  const own = onDisk && new OwnProject(onDisk, folders);
  // A click must not take the focus from the input of the omnibox.
  const renderer = await createCliRenderer({ exitOnCtrlC: false, autoFocus: false });
  const root = createRoot(renderer); // with a bug in what it draws, the terminal and the program that it debugs also need an end
  const ended = Promise.withResolvers<void>();
  // The terminal was closed, or something asks the program to end.
  for (const signal of ["SIGHUP", "SIGTERM"] as const) process.once(signal, () => ended.resolve());
  let project: Project | null = null;
  try {
    const chosen = Promise.withResolvers<string>();
    if (path !== null) chosen.resolve(path);
    else root.render(<FilePicker own={own!} onChoose={chosen.resolve} onClose={ended.resolve} />);
    const program = await Promise.race([chosen.promise, ended.promise]);
    if (program === undefined) return;
    const saved = own ? { program: resolve(program), places: [], files: {} } : await readProject(folders.data, resolve(program));
    project = new Project({
      startEngine: (file, onEvent) => startEngine(file, folders, own && own.now, onEvent, (message) => ended.reject(new Error(message))),
      saved: { ...saved, places: [...new Set([...saved.places, ...places.map((place) => resolve(place))])] },
      save: (changed) => writeProject(folders.data, changed),
      own, crashLog, server, maxMemory: MAX_MEMORY, quit: ended.resolve,
    });
    root.render(<App project={project} />);
    await ended.promise;
  } finally {
    renderer.destroy();
    await project?.stop();
  }
}

export interface Screen { path: string | null; places: readonly string[]; crashLog: string | null; server: string | null; onDisk: SavedOnDisk | null }
