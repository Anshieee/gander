import { basename } from "node:path";
import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { startEngine, userFolders } from "../engine/index.ts";
import { App } from "./App.tsx";
import { Workspace } from "./model/workspace.ts";

/** Shows a file until the user quits. It throws when the engine has a bug. */
export async function startTui(path: string): Promise<void> {
  // A click must not take the focus from the input of the omnibox.
  const renderer = await createCliRenderer({ exitOnCtrlC: false, autoFocus: false });
  const ended = Promise.withResolvers<void>();
  const workspace = new Workspace((onEvent) => startEngine(path, userFolders(), onEvent, (message) => ended.reject(new Error(message))), ended.resolve);
  // The terminal was closed, or something asks the program to end.
  for (const signal of ["SIGHUP", "SIGTERM"] as const) process.once(signal, () => ended.resolve());
  createRoot(renderer).render(<App workspace={workspace} name={basename(path)} />);
  try {
    await ended.promise;
  } finally {
    renderer.destroy();
    workspace.engine.stop();
  }
}
