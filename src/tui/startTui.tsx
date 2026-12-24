import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { startEngine, userFolders } from "../engine/index.ts";
import { App } from "./App.tsx";
import { MAX_MEMORY, Project } from "./model/project.ts";

/** Shows a file and the libraries that are in some places, and a crash of it when there is a log, until the user quits. It throws when the engine has a bug. */
export async function startTui(program: string, places: readonly string[], crashLog: string | null): Promise<void> {
  // A click must not take the focus from the input of the omnibox.
  const renderer = await createCliRenderer({ exitOnCtrlC: false, autoFocus: false });
  const ended = Promise.withResolvers<void>();
  const project = new Project({
    startEngine: (path, onEvent) => startEngine(path, userFolders(), onEvent, (message) => ended.reject(new Error(message))),
    program, places, crashLog, maxMemory: MAX_MEMORY, quit: ended.resolve,
  });
  // The terminal was closed, or something asks the program to end.
  for (const signal of ["SIGHUP", "SIGTERM"] as const) process.once(signal, () => ended.resolve());
  createRoot(renderer).render(<App project={project} />);
  try {
    await ended.promise;
  } finally {
    renderer.destroy();
    project.stop();
  }
}
