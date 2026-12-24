import type { CrashStackView } from "../../engine/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Workspace } from "../model/workspace.ts";
import type { Asked } from "../view/TextInput.tsx";

/** The crash log that the user reads next to the code. */
export class Crashes {
  question: Asked | null = null;
  /** null: there is none. */
  stacks: readonly CrashStackView[] | null = null;
  /** The frame in the centre, counting those of all the stacks. */
  selected = 0;
  private path = "";

  /** `waits`: a log to open when the analysis ends, because before that the functions of its calls can be missing. */
  constructor(private readonly workspace: Workspace, private waits: string | null) {}

  /** Asks which log to open, or closes the one that is open. */
  toggle(): void {
    if (this.stacks) this.stacks = null;
    else this.question = { title: "Crash log to open", text: this.path, problem: null };
    this.workspace.update({});
  }

  async answer(path: string): Promise<void> {
    const { file } = this.workspace;
    this.question = null;
    this.path = path.trim();
    if (file.kind !== "open" || !file.progress.done) {
      this.waits = this.path;
      return this.workspace.editor.say("The log opens when the analysis ends");
    }
    const found = await this.workspace.engine.crash(this.path);
    if ("problem" in found) {
      this.question = { title: "Crash log to open", text: this.path, ...found };
      return this.workspace.update({});
    }
    this.stacks = found;
    this.select(this.frames.findIndex(({ at }) => at !== null));
  }

  closeQuestion(): void {
    this.question = null;
    this.workspace.update({});
  }

  /** Goes to the code of a frame. */
  select(index: number): void {
    this.selected = index;
    const at = this.frames[index]!.at;
    if (at !== null) void this.goTo(at);
  }

  /** Goes to the caller, with 1, or to what it called, with -1. It leaves out the frames of other files. */
  move(delta: 1 | -1): void {
    const { frames } = this;
    let next = this.selected + delta;
    while (frames[next]?.at === null) next += delta;
    if (frames[next]) this.select(next);
  }

  /** The analysis ended. */
  analysisEnded(): void {
    const path = this.waits;
    this.waits = null;
    if (path !== null) void this.answer(path);
  }

  /** A function can have another name after an edit. */
  async refresh(): Promise<void> {
    if (!this.stacks) return;
    const found = await this.workspace.engine.crash(this.path);
    if (!("problem" in found) && this.stacks) this.stacks = found;
    this.workspace.update({});
  }

  private get frames() {
    return this.stacks?.flatMap(({ frames }) => frames) ?? [];
  }

  private async goTo(at: Address): Promise<void> {
    const place = await this.workspace.engine.locate(at);
    if (place) this.workspace.open(place);
  }
}
