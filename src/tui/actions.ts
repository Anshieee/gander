import type { Workspace } from "./model/workspace.ts";

/** Something the user can do on the screen. The omnibox and the keys use the same list. */
export interface Action {
  title: string;
  /** Such as "ctrl+o". The first one is the one to show. An action with none is only in the omnibox. */
  keys: readonly string[];
  run(workspace: Workspace): void;
}

export const ACTIONS: readonly Action[] = [
  { title: "Go to a function, a name or an address", keys: ["ctrl+o", "g"], run: (workspace) => workspace.update({ omnibox: { text: "" } }) },
  { title: "Go to a file of the project", keys: ["@"], run: ({ project }) => project.askFile() },
  { title: "Show the edits without a sure place in the new version", keys: ["?"], run: ({ project }) => project.askUnplaced() },
  { title: "Add this file to the project, or move the edits to its new version", keys: ["a"], run: ({ project }) => void project.addActive() },
  { title: "Go to the entry point", keys: ["e"], run: (workspace) => workspace.openStart() },
  { title: "Follow the selected row, or open the value in it", keys: ["return"], run: (workspace) => workspace.follow() },
  { title: "Go back", keys: ["escape", "alt+left"], run: (workspace) => workspace.project.back() },
  { title: "Go forward", keys: ["alt+right", "f"], run: (workspace) => workspace.project.forward() },
  { title: "Highlight a register of the selected instruction", keys: ["r"], run: (workspace) => workspace.highlightNextRegister() },
  { title: "Change between code or a value and its bytes", keys: ["h"], run: (workspace) => void workspace.switchView() },
  { title: "Show what uses this, or hide it", keys: ["x"], run: (workspace) => workspace.toggleRight("uses") },
  { title: "Show what uses this in all the files of the project", keys: ["u"], run: (workspace) => void workspace.project.stacks.showProjectUses() },
  { title: "Show the places of the stack that the function uses, or hide them", keys: ["ctrl+k"], run: (workspace) => workspace.toggleRight("frame") },
  { title: "Rename the selected thing", keys: ["n"], run: (workspace) => workspace.editor.askName() },
  { title: "Comment the selected row", keys: [";"], run: (workspace) => workspace.editor.askComment() },
  { title: "Say in C what the function takes and returns", keys: ["y"], run: (workspace) => workspace.editor.askPrototype() },
  { title: "Use the types and functions of a header", keys: [], run: (workspace) => workspace.editor.askHeader() },
  { title: "Correct: the function never returns, or it does", keys: [], run: (workspace) => void workspace.editor.toggleFunctionReturns() },
  { title: "Correct: the selected call never returns, or it does", keys: [], run: (workspace) => void workspace.editor.toggleCallReturns() },
  { title: "Correct: a function starts at the selected row, or none does", keys: [], run: (workspace) => void workspace.editor.toggleStart() },
  { title: "Correct: where the selected jump can go", keys: [], run: (workspace) => workspace.editor.askTargets() },
  { title: "Mark the function as reviewed, or take the mark away", keys: ["v"], run: (workspace) => void workspace.editor.toggleMark("reviewed") },
  { title: "Mark the function as suspicious, or take the mark away", keys: ["!"], run: (workspace) => void workspace.editor.toggleMark("suspicious") },
  { title: "Show only the functions without a mark, the suspicious ones, the reviewed ones, or all", keys: ["/"], run: (workspace) => workspace.nextFilter() },
  { title: "Undo your last name, comment, mark, declaration or correction", keys: ["ctrl+z"], run: (workspace) => void workspace.editor.undo("user") },
  { title: "Do the undone name, comment, mark, declaration or correction again", keys: ["ctrl+y"], run: (workspace) => void workspace.editor.redo("user") },
  { title: "Undo the last name, comment, mark, declaration or correction of an agent", keys: [], run: (workspace) => void workspace.editor.undo("agent") },
  { title: "Emulate this function", keys: ["m"], run: (workspace) => workspace.project.runner.askArguments() },
  { title: "Run one instruction", keys: ["s", "f7"], run: (workspace) => void workspace.project.runner.resume({ kind: "step" }) },
  { title: "Run one instruction, with all that it calls", keys: ["o", "f8"], run: (workspace) => void workspace.project.runner.resume({ kind: "stepOver" }) },
  { title: "Run until the function returns", keys: ["w", "ctrl+f7"], run: (workspace) => void workspace.project.runner.resume({ kind: "stepOut" }) },
  { title: "Go back one instruction", keys: ["b"], run: (workspace) => void workspace.project.runner.resume({ kind: "stepBack" }) },
  { title: "Run until something stops it", keys: ["c", "f9"], run: (workspace) => void workspace.project.runner.resume({ kind: "run" }) },
  { title: "Run until the selected row", keys: ["t", "f4"], run: (workspace) => void workspace.project.runner.runToRow() },
  { title: "Put a breakpoint at the selected instruction, or take it away", keys: ["p", "f2"], run: (workspace) => void workspace.project.runner.toggleBreakpoint() },
  { title: "Show the memory of the code that runs, or hide it", keys: ["alt+m"], run: (workspace) => workspace.project.runner.memory.toggle() },
  { title: "Debug this program in a real process", keys: ["ctrl+d"], run: (workspace) => workspace.project.runner.askServer() },
  { title: "Stop the code that runs, or end it", keys: ["d"], run: (workspace) => workspace.project.runner.stop() },
  { title: "Open a crash log or a core dump, or close the calls or the uses at the right", keys: ["l"], run: (workspace) => workspace.project.stacks.toggleCrash() },
  { title: "Show how data from outside gets to this function", keys: ["i"], run: (workspace) => void workspace.project.stacks.showRoutes() },
  { title: "Go to the next call at the right", keys: ["]"], run: (workspace) => workspace.project.stacks.move(1) },
  { title: "Go to the call before at the right", keys: ["["], run: (workspace) => workspace.project.stacks.move(-1) },
  { title: "Go to the next panel", keys: ["tab"], run: (workspace) => workspace.nextPanel() },
  {
    title: "Show or hide the functions", keys: ["ctrl+b"],
    run: (workspace) => workspace.update({ functionsShown: !workspace.functionsShown, panel: "main" }),
  },
  { title: "Quit", keys: ["ctrl+c", "q"], run: (workspace) => workspace.project.quit() },
];
