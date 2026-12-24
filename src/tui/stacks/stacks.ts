import type { StackView } from "../../engine/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Workspace } from "../model/workspace.ts";
import type { Asked } from "../view/TextInput.tsx";

type Load = () => Promise<readonly StackView[] | { problem: string }>;

interface Shown {
  title: string;
  stacks: readonly StackView[];
  /** Asks for them again, because a function can have another name after an edit. */
  load: Load;
}

/** The calls that the user follows next to the code: those of a crash log, or those that bring data to a function. */
export class Stacks {
  /** For the path of a crash log. */
  question: Asked | null = null;
  /** null: there are none. */
  shown: Shown | null = null;
  /** The frame in the centre, counting those of all the stacks. */
  selected = 0;
  private logPath = "";

  /** `waits`: a log to open when the analysis ends, because before that the functions of its calls can be missing. */
  constructor(private readonly workspace: Workspace, private waits: string | null) {}

  /** Asks which log to open, or closes what is there. */
  toggleCrash(): void {
    if (this.shown) this.shown = null;
    else this.ask(this.logPath, null);
    this.workspace.update({});
  }

  async openLog(path: string): Promise<void> {
    const { file, engine, editor } = this.workspace;
    this.question = null;
    this.logPath = path.trim();
    if (file.kind !== "open" || !file.progress.done) {
      this.waits = this.logPath;
      return editor.say("The log opens when the analysis ends");
    }
    const load = () => engine.crash(this.logPath);
    const stacks = await load();
    if ("problem" in stacks) this.ask(this.logPath, stacks.problem);
    else this.show({ title: "Crash", stacks, load });
    this.workspace.update({});
  }

  /** Shows how data from outside can get to the function in the centre. */
  async showRoutes(): Promise<void> {
    const { current, engine, editor, listing } = this.workspace;
    if (current?.kind !== "code") return editor.say("Only a function has calls that lead to it");
    const name = listing.page?.name ?? "";
    const load = () => engine.routes(current.function);
    const stacks = await load();
    if (stacks.length === 0) return editor.say(`No calls lead to ${name} from outside`);
    // The first frame is far away, and the user is in the function that they want to read.
    this.shown = { title: `From outside to ${name}`, stacks, load };
    this.selected = -1;
    this.workspace.update({});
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

  /** Goes to the next frame with 1, or to the one before with -1. It leaves out those of other files. */
  move(delta: 1 | -1): void {
    const { frames } = this;
    let next = this.selected + delta;
    while (frames[next]?.at === null) next += delta;
    if (frames[next]) this.select(next);
  }

  analysisEnded(): void {
    const path = this.waits;
    this.waits = null;
    void this.refresh(); // more calls can lead to the function now
    if (path !== null) void this.openLog(path);
  }

  async refresh(): Promise<void> {
    const { shown } = this;
    if (!shown) return;
    const stacks = await shown.load();
    if (!("problem" in stacks) && this.shown === shown) this.shown = { ...shown, stacks };
    this.workspace.update({});
  }

  private get frames() {
    return this.shown?.stacks.flatMap(({ frames }) => frames) ?? [];
  }

  private show(shown: Shown): void {
    this.shown = shown;
    this.select(this.frames.findIndex(({ at }) => at !== null));
  }

  private ask(text: string, problem: string | null): void {
    this.question = { title: "Crash log to open", text, problem };
  }

  private async goTo(at: Address): Promise<void> {
    const place = await this.workspace.engine.locate(at);
    if (place) this.workspace.open(place);
  }
}
