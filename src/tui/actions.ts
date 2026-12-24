import type { Workspace } from "./model/workspace.ts";

/** Something the user can do on the screen. The omnibox and the keys use the same list. */
export interface Action {
  title: string;
  /** Such as "ctrl+o". The first one is the one to show. */
  keys: readonly string[];
  run(workspace: Workspace): void;
}

export const ACTIONS: readonly Action[] = [
  { title: "Go to a function, a name or an address", keys: ["ctrl+o", "g"], run: (workspace) => workspace.update({ omniboxOpen: true }) },
  { title: "Go to the entry point", keys: ["e"], run: (workspace) => workspace.openStart() },
  { title: "Follow the selected row, or open the value in it", keys: ["return"], run: (workspace) => workspace.follow() },
  { title: "Go back", keys: ["escape", "alt+left"], run: (workspace) => workspace.back() },
  { title: "Go forward", keys: ["alt+right", "f"], run: (workspace) => workspace.forward() },
  { title: "Highlight a register of the selected instruction", keys: ["r"], run: (workspace) => workspace.highlightNextRegister() },
  { title: "Change between code or a value and its bytes", keys: ["x"], run: (workspace) => void workspace.switchView() },
  {
    title: "Switch between the functions and the centre", keys: ["tab"],
    run: (workspace) => workspace.update({ panel: workspace.panel === "main" ? "functions" : "main", functionsShown: true }),
  },
  {
    title: "Show or hide the functions", keys: ["ctrl+b"],
    run: (workspace) => workspace.update({ functionsShown: !workspace.functionsShown, panel: "main" }),
  },
  { title: "Quit", keys: ["ctrl+c", "q"], run: (workspace) => workspace.quit() },
];
