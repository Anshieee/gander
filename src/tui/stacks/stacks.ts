import { basename } from "node:path";
import type { StackView, UsesSearch } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import { NO_PROJECT, type Project } from "../model/project.ts";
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

/** The places that the user follows next to the code: the calls of a crash log, those that bring data to a function, or the uses of something in the files of the project. */
export class Stacks {
  /** For the path of a crash log. */
  question: Asked | null = null;
  /** null: there are none. */
  shown: Shown | null = null;
  /** The frame in the centre, counting those of all the stacks. */
  selected = 0;
  /** The search for the uses that are shown, while it goes on. */
  private search: UsesSearch | null = null;
  private logPath = "";
  /** The program of the log. */
  private program: string;

  /** A log to open when the analysis of its file ends, because before that the functions of its calls can be missing. */
  private waits: { log: string; file: string } | null;

  constructor(private readonly project: Project, log: string | null) {
    this.program = project.program;
    this.waits = log === null ? null : { log, file: project.program };
  }

  /** Asks which log to open, or closes what is there. */
  toggleCrash(): void {
    const { runner } = this.project;
    if (runner.view?.kind === "core") return void runner.end();
    if (this.shown) this.close();
    else this.ask(this.logPath, null);
    this.project.changed();
  }

  /** Takes away what is shown. */
  close(): void {
    this.search?.stop();
    this.search = null;
    this.shown = null;
  }

  async openLog(path: string, workspace = this.project.active): Promise<void> {
    const { file, editor } = workspace;
    this.question = null;
    this.logPath = path.trim();
    if (file.kind !== "open" || !file.progress.done) {
      this.waits = { log: this.logPath, file: workspace.path };
      return editor.say("The log opens when the analysis ends");
    }
    if (await workspace.engine.isCoreDump(this.logPath)) {
      const problem = await this.project.runner.openCore(this.logPath);
      if (problem) this.ask(this.logPath, problem.problem);
      return;
    }
    this.program = this.project.program;
    const load = () => this.readCrash(workspace);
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
    this.close();
    this.shown = { file: workspace, title: `From outside to ${name}`, stacks, load };
    this.selected = -1;
    this.project.changed();
  }

  /** Shows what uses the thing in the centre, in all the files of the project. They come one file after another. */
  async showProjectUses(): Promise<void> {
    const { active: file, own, runner } = this.project;
    const { current, editor, path } = file;
    if (!own) return editor.say(NO_PROJECT);
    if (!own.has(path)) return editor.say("This file is not in the project. a adds it");
    if (runner.view) return editor.say("End the code that runs first, with d");
    if (!current) return;
    const at = current.kind === "code" ? current.function : current.kind === "value" ? current.variable : current.at;
    const name = (current.kind === "code" ? file.listing.page?.name : current.kind === "value" ? file.value.page?.name : null) ?? hex(at);
    this.close();
    const stacks: StackView[] = [];
    const show = (ended: boolean) => {
      const count = stacks.reduce((sum, { frames }) => sum + frames.length, 0);
      // The name goes last, because it can be too long for the panel.
      const title = `${ended ? "" : "So far, "}${count.toLocaleString("en-US")} ${count === 1 ? "use" : "uses"} in the project of ${name}`;
      this.shown = { file, title, stacks: [...stacks], load: () => Promise.resolve(stacks) };
      this.project.changed();
    };
    const search = own.findUses(path, at, (view) => { stacks.push(view); show(false); });
    this.search = search;
    this.selected = -1;
    show(false);
    const diagnostics = await search.end;
    this.search = null;
    if (stacks.length > 0) show(true);
    else this.close();
    const problems = diagnostics.map(({ part, problem }) => `${basename(part)}: ${problem}`);
    const message = [...(stacks.length > 0 ? [] : [`No file of the project uses ${name}`]), ...problems].join(". ");
    if (message !== "") this.project.active.editor.say(message);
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
    const { file, stacks } = this.shown!;
    if (at !== null) this.project.openLocation({ path: stacks[this.placeOf(index)[0]]!.path ?? file.path, address: at });
    else if (module) void this.project.libraries.followModule(file, module, (path) => void this.openIn(path, ...this.placeOf(index)));
    else this.project.changed();
  }

  /** Goes to the next frame with 1, or to the one before with -1. It leaves out those of other files. */
  move(delta: 1 | -1): void {
    const { runner } = this.project;
    if (runner.view) return runner.moveCall(delta);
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
    this.close();
    this.shown = shown;
    this.select(this.frames.findIndex(({ at }) => at !== null));
  }

  private ask(text: string, problem: string | null): void {
    this.question = { title: "Crash log or core dump to open", text, problem };
  }

  private readCrash({ engine }: Workspace): Promise<readonly StackView[] | { problem: string }> {
    return engine.crash(this.logPath, this.program, this.project.libraries.places);
  }

  /** The stack of a frame, and its place in the stack. */
  private placeOf(index: number): [number, number] {
    let left = index;
    const stack = this.shown!.stacks.findIndex(({ frames }) => (left -= frames.length) < 0);
    return [stack, left + this.shown!.stacks[stack]!.frames.length];
  }

  /** Goes to a frame of the crash log in the file of a library. */
  private async openIn(path: string, stack: number, frame: number): Promise<void> {
    const file = this.project.openFile(path);
    void this.refresh(this.shown!.file); // a core dump can have more calls with the file of the library
    await file.analyzed; // the names in the log are not enough to find a function that has none
    const stacks = await this.readCrash(file);
    const at = "problem" in stacks ? null : stacks[stack]?.frames[frame]?.at;
    if (at) file.goTo(at);
    else file.editor.say("gander cannot find the code of this call");
  }
}
