import { fuzzyMatch } from "../../engine/index.ts";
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
export async function findResults(text: string, { engine, project: { runner } }: Workspace): Promise<Results> {
  if (text.startsWith(">")) return { items: findActions(text.slice(1).trim()), more: 0 };
  const isComment = text.startsWith(":");
  const [{ hits, more }, live] = await Promise.all([
    isComment ? engine.searchComments(text.slice(1).trim()) : engine.search(text.trim()),
    isComment || !runner.file || runner.isRunning ? null : runner.file.engine.findInRun(text),
  ]);
  const value = text.trim();
  const inRun: Result[] = live === null || "problem" in live ? [] : [{ key: "in the run", label: value, positions: [], detail: "in memory now", choose: () => void runner.memory.follow(value) }];
  const inFile = hits.map(({ place, name, positions }): Result => ({
    key: `${place.at} ${name}`, label: name ?? "data", positions, detail: `${place.kind === "code" ? "" : "data  "}${place.at.toString(16)}`,
    choose: (workspace) => workspace.open(place),
  }));
  return { more, items: [...inRun, ...inFile] };
}

function findActions(text: string): Result[] {
  return ACTIONS.flatMap(({ title, keys, run }) => {
    const match = fuzzyMatch(text, title);
    return match ? [{ key: title, label: title, positions: match.positions, detail: keys[0] ?? "", choose: run, score: match.score }] : [];
  }).sort((a, b) => b.score - a.score);
}
