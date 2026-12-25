import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { resolve } from "node:path";
import { type Project as OwnProject, readProject, startEngine, userFolders, writeProject } from "../engine/index.ts";
import { App } from "./App.tsx";
import { MAX_MEMORY, Project } from "./model/project.ts";

/** Shows a file and the libraries that are in some places, a crash of it when there is a log, and a process of it when there is a gdbserver, until the user quits. `own`: the project with its edits. It throws when the engine has a bug. */
export async function startTui(path: string, places: readonly string[], crashLog: string | null, server: string | null, own: OwnProject | null): Promise<void> {
  const folders = userFolders();
  const saved = await readProject(folders.data, resolve(path));
  // A click must not take the focus from the input of the omnibox.
  const renderer = await createCliRenderer({ exitOnCtrlC: false, autoFocus: false });
  const ended = Promise.withResolvers<void>();
  const project = new Project({
    startEngine: (file, onEvent) => startEngine(file, folders, own, onEvent, (message) => ended.reject(new Error(message))),
    saved: { ...saved, places: [...new Set([...saved.places, ...places.map((place) => resolve(place))])] },
    save: (project) => writeProject(folders.data, project),
    crashLog, server, maxMemory: MAX_MEMORY, quit: ended.resolve,
  });
  // The terminal was closed, or something asks the program to end.
  for (const signal of ["SIGHUP", "SIGTERM"] as const) process.once(signal, () => ended.resolve());
  try {
    createRoot(renderer).render(<App project={project} />); // with a bug here, the terminal and the program that it debugs also need an end
    await ended.promise;
  } finally {
    renderer.destroy();
    await project.stop();
  }
}
