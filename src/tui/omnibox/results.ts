import { type Engine, fuzzyMatch } from "../../engine/index.ts";
import { ACTIONS } from "../actions.ts";
import type { Workspace } from "../model/workspace.ts";

export interface Result {
  key: string;
  label: string;
  /** The places in the label that match the text. */
  positions: readonly number[];
  /** At the right: an address or a key. */
  detail: string;
  choose(workspace: Workspace): void;
}

export interface Results { items: readonly Result[]; more: number }

/** What the omnibox finds: actions for ">text", comments for ":text", and functions and data for anything else. */
export async function findResults(text: string, engine: Engine): Promise<Results> {
  if (text.startsWith(">")) return { items: findActions(text.slice(1).trim()), more: 0 };
  const { hits, more } = await (text.startsWith(":") ? engine.searchComments(text.slice(1).trim()) : engine.search(text.trim()));
  return {
    more,
    items: hits.map(({ place, name, positions }) => ({
      key: `${place.at} ${name}`, label: name ?? "data", positions, detail: `${place.kind === "code" ? "" : "data  "}${place.at.toString(16)}`,
      choose: (workspace) => workspace.open(place),
    })),
  };
}

function findActions(text: string): Result[] {
  return ACTIONS.flatMap(({ title, keys, run }) => {
    const match = fuzzyMatch(text, title);
    return match ? [{ key: title, label: title, positions: match.positions, detail: keys[0] ?? "", choose: run, score: match.score }] : [];
  }).sort((a, b) => b.score - a.score);
}
