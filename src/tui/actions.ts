import type { Workspace } from "./model/workspace.ts";

/** Something the user can do on the screen. The omnibox and the keys use the same list. */
export interface Action {
  title: string;
  /** Such as "ctrl+o". The first one is the one to show. */
  keys: readonly string[];
  run(workspace: Workspace): void;
}

export const ACTIONS: readonly Action[] = [
  { title: "Go to a function or address", keys: ["ctrl+o", "g"], run: (workspace) => workspace.update({ omniboxOpen: true }) },
  { title: "Go to the entry point", keys: ["e"], run: (workspace) => workspace.openStart() },
  { title: "Follow the selected row", keys: ["return"], run: (workspace) => workspace.follow() },
  { title: "Go back", keys: ["escape", "alt+left"], run: (workspace) => workspace.back() },
  { title: "Go forward", keys: ["alt+right", "f"], run: (workspace) => workspace.forward() },
  { title: "Highlight a register of the selected instruction", keys: ["r"], run: (workspace) => workspace.highlightNextRegister() },
  {
    title: "Switch between the functions and the listing", keys: ["tab"],
    run: (workspace) => workspace.update({ panel: workspace.panel === "listing" ? "functions" : "listing", functionsShown: true }),
  },
  {
    title: "Show or hide the functions", keys: ["ctrl+b"],
    run: (workspace) => workspace.update({ functionsShown: !workspace.functionsShown, panel: "listing" }),
  },
  { title: "Quit", keys: ["ctrl+c", "q"], run: (workspace) => workspace.quit() },
];
