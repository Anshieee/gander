import { candidateTexts, fuzzyMatch, type ListedFile, NOT_THERE, shortPath } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import { ACTIONS } from "../actions.ts";
import type { Workspace } from "../model/workspace.ts";

export interface Result {
  key: string;
  label: string;
  /** The places in the label that match the text. */
  positions: readonly number[];
  /** At the right: an address or a key. */
  detail: string;
  /** Why it cannot be chosen. */
  problem?: string;
  choose(): void;
  /** Takes away what it is about, and not only the result. */
  discard?(): void;
}

export interface Results { items: readonly Result[]; more: number }

/** What the omnibox finds: actions for ">text", files of the project for "@text", comments for ":text", edits without a sure place for "?text", and functions and data for anything else. */
export async function findResults(text: string, workspace: Workspace, files: readonly ListedFile[]): Promise<Results> {
  const { engine, project } = workspace;
  const { runner, own } = project;
  if (text === "") return { items: [], more: 0 };
  if (text.startsWith(">")) return { items: findActions(text.slice(1).trim(), workspace), more: 0 };
  if (text.startsWith("@")) return own ? findFiles(text.slice(1).trim(), own.folder, files, (path) => project.openProgramAt(path)) : { items: [], more: 0 };
  if (text.startsWith("?")) return { items: findUnplaced(text.slice(1).trim(), workspace), more: 0 };
  const isComment = text.startsWith(":");
  const [{ hits, more }, live] = await Promise.all([
    isComment ? engine.searchComments(text.slice(1).trim()) : engine.search(text.trim()),
    isComment || !runner.file || runner.isRunning ? null : runner.file.engine.findInRun(text),
  ]);
  const value = text.trim();
  const inRun: Result[] = live === null || "problem" in live ? [] : [{ key: "in the run", label: value, positions: [], detail: "in memory now", choose: () => void runner.memory.follow(value) }];
  const inFile = hits.map(({ place, name, positions }): Result => ({
    key: `${place.at} ${name}`, label: name ?? "data", positions, detail: `${place.kind === "code" ? "" : "data  "}${place.at.toString(16)}`,
    choose: () => workspace.open(place),
  }));
  return { more, items: [...inRun, ...inFile] };
}

/** The files of a project, in its order when there is no text. */
export function findFiles(text: string, folder: string, files: readonly ListedFile[], open: (path: string) => void): Results {
  const found = files.flatMap(({ file: { path }, isThere, edits }) => {
    const label = shortPath(folder, path);
    const match = fuzzyMatch(text, label);
    const detail = !isThere ? "not there" : edits === 0 ? "" : `${edits} ${edits === 1 ? "edit" : "edits"}`;
    const problem = isThere ? {} : { problem: `${label}: ${NOT_THERE}` };
    return match ? [{ key: path, label, positions: match.positions, detail, ...problem, choose: () => open(path), score: match.score }] : [];
  });
  return { items: found.sort((a, b) => b.score - a.score), more: 0 };
}

/** One result for each candidate. The edits without one go last. */
function findUnplaced(text: string, workspace: Workspace): Result[] {
  return workspace.unplaced.flatMap((unplaced, i) => {
    const { edit: { kind, value, address: old }, before, why, candidates } = unplaced;
    const what = `${kind} ${value}`;
    const label = `${what}: ${why}`;
    const match = fuzzyMatch(text, label);
    if (!match) return [];
    const shared = { label, positions: match.positions, score: match.score, discard: () => workspace.project.discard(unplaced) };
    if (candidates.length === 0) return [{ ...shared, key: `${i}`, detail: "no candidate", problem: `It was at ${hex(old)}${kind === "name" ? "" : ` ${before}`}. gander has no candidate for it now`, choose() {} }];
    return candidateTexts(unplaced).map((detail, at) => ({
      ...shared, key: `${i} ${detail}`, detail,
      choose() {
        workspace.goTo(candidates[at]!.address);
        workspace.editor.say(kind === "name" ? `If this is ${value}, give it the name with n. Then a moves its other edits` : `It was at ${before}: ${what}`);
      },
    }));
  }).sort((a, b) => b.score - a.score || Number("problem" in a) - Number("problem" in b));
}

function findActions(text: string, workspace: Workspace): Result[] {
  return ACTIONS.flatMap(({ title, keys, run }) => {
    const match = fuzzyMatch(text, title);
    return match ? [{ key: title, label: title, positions: match.positions, detail: keys[0] ?? "", choose: () => run(workspace), score: match.score }] : [];
  }).sort((a, b) => b.score - a.score);
}
