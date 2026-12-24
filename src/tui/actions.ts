import type { Workspace } from "./model/workspace.ts";

/** Something the user can do on the screen. The omnibox and the keys use the same list. */
export interface Action {
  title: string;
  /** Such as "ctrl+o". The first one is the one to show. An action with none is only in the omnibox. */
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
  { title: "Show what uses this, or hide it", keys: ["u"], run: (workspace) => workspace.toggleUses() },
  { title: "Rename the selected thing", keys: ["n"], run: (workspace) => workspace.editor.askName() },
  { title: "Comment the selected row", keys: [";"], run: (workspace) => workspace.editor.askComment() },
  { title: "Undo your last name or comment", keys: ["ctrl+z"], run: (workspace) => void workspace.editor.undo("user") },
  { title: "Do the undone name or comment again", keys: ["ctrl+y"], run: (workspace) => void workspace.editor.redo("user") },
  { title: "Undo the last name or comment of an agent", keys: [], run: (workspace) => void workspace.editor.undo("agent") },
  { title: "Go to the next panel", keys: ["tab"], run: (workspace) => workspace.nextPanel() },
  {
    title: "Show or hide the functions", keys: ["ctrl+b"],
    run: (workspace) => workspace.update({ functionsShown: !workspace.functionsShown, panel: "main" }),
  },
  { title: "Quit", keys: ["ctrl+c", "q"], run: (workspace) => workspace.quit() },
];
