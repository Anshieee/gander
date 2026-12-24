import type { KeyEvent } from "@opentui/core";
import { ACTIONS } from "./actions.ts";
import type { Workspace } from "./model/workspace.ts";

const MOVES: Record<string, (list: Workspace["activeList"]) => void> = {
  up: (list) => list.move(-1),
  down: (list) => list.move(1),
  k: (list) => list.move(-1),
  j: (list) => list.move(1),
  pageup: (list) => list.movePages(-1),
  pagedown: (list) => list.movePages(1),
  home: (list) => void list.toStart(),
  end: (list) => void list.toEnd(),
};

/** The name that the lists of keys use, such as "ctrl+o". */
export function keyName({ ctrl, option, meta, name }: KeyEvent): string {
  return `${ctrl ? "ctrl+" : ""}${option || meta ? "alt+" : ""}${name}`;
}

/** Handles a key while no input is open. */
export function pressKey(key: KeyEvent, workspace: Workspace): void {
  const name = keyName(key);
  workspace.editor.clearMessage();
  const action = ACTIONS.find(({ keys }) => keys.includes(name));
  if (action) action.run(workspace);
  else if (Object.hasOwn(MOVES, name)) MOVES[name]!(workspace.activeList);
}
