import type { StackView } from "../../engine/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Project } from "../model/project.ts";
import type { Workspace } from "../model/workspace.ts";
import type { Asked } from "../view/TextInput.tsx";

type Load = () => Promise<readonly StackView[] | { problem: string }>;

interface Shown {
  /** The file that has the calls. */
  file: Workspace;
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

  /** A log to open when the analysis of its file ends, because before that the functions of its calls can be missing. */
  private waits: { log: string; file: string } | null;

  constructor(private readonly project: Project, log: string | null) {
    this.waits = log === null ? null : { log, file: project.program };
  }

  /** Asks which log to open, or closes what is there. */
  toggleCrash(): void {
    if (this.shown) this.shown = null;
    else this.ask(this.logPath, null);
    this.project.changed();
  }

  async openLog(path: string, workspace = this.project.active): Promise<void> {
    const { file, engine, editor } = workspace;
    this.question = null;
    this.logPath = path.trim();
    if (file.kind !== "open" || !file.progress.done) {
      this.waits = { log: this.logPath, file: workspace.path };
      return editor.say("The log opens when the analysis ends");
    }
    const load = () => engine.crash(this.logPath);
    const stacks = await load();
    if ("problem" in stacks) this.ask(this.logPath, stacks.problem);
    else this.show({ file: workspace, title: "Crash", stacks, load });
    this.project.changed();
  }

  /** Shows how data from outside can get to the function in the centre. */
  async showRoutes(): Promise<void> {
    const workspace = this.project.active;
    const { current, engine, editor, listing } = workspace;
    if (current?.kind !== "code") return editor.say("Only a function has calls that lead to it");
    const name = listing.page?.name ?? "";
    const load = () => engine.routes(current.function);
    const stacks = await load();
    if (stacks.length === 0) return editor.say(`No calls lead to ${name} from outside`);
    // The first frame is far away, and the user is in the function that they want to read.
    this.shown = { file: workspace, title: `From outside to ${name}`, stacks, load };
    this.selected = -1;
    this.project.changed();
  }

  closeQuestion(): void {
    this.question = null;
    this.project.changed();
  }

  /** Goes to the code of a frame. */
  select(index: number): void {
    this.selected = index;
    const { at, module } = this.frames[index]!;
    const { file } = this.shown!;
    if (at !== null) this.project.openLocation({ path: file.path, address: at });
    else if (module) void this.project.libraries.followModule(file, module, (path) => void this.openIn(path, index));
    else this.project.changed();
  }

  /** Goes to the next frame with 1, or to the one before with -1. It leaves out those of other files. */
  move(delta: 1 | -1): void {
    const { frames } = this;
    let next = this.selected + delta;
    while (frames[next]?.at === null) next += delta;
    if (frames[next]) this.select(next);
  }

  analysisEnded(file: Workspace): void {
    void this.refresh(file); // more calls can lead to the function now
    if (this.waits?.file !== file.path) return;
    void this.openLog(this.waits.log, file);
    this.waits = null;
  }

  /** After a change in a file. */
  async refresh(file: Workspace): Promise<void> {
    const { shown } = this;
    if (shown?.file !== file) return;
    const stacks = await shown.load();
    if (!("problem" in stacks) && this.shown === shown) this.shown = { ...shown, stacks };
    this.project.changed();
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

  /** Goes to a frame of the crash log in the file of a library. */
  private async openIn(path: string, index: number): Promise<void> {
    const file = this.project.openFile(path);
    await file.analyzed; // the names in the log are not enough to find a function that has none
    const stacks = await file.engine.crash(this.logPath);
    const at = "problem" in stacks ? null : stacks.flatMap(({ frames }) => frames)[index]?.at;
    if (at) file.goTo(at);
    else file.editor.say("gander cannot find the code of this call");
  }
}
