import { basename } from "node:path";
import type { Engine, EngineEvent, Location, Place, SavedProject, UnplacedEdit } from "../../engine/index.ts";
import { Runner } from "../run/runner.ts";
import { Stacks } from "../stacks/stacks.ts";
import { History } from "./history.ts";
import { Libraries } from "./libraries.ts";
import type { OwnProject } from "./ownProject.ts";
import { Workspace } from "./workspace.ts";

export type StartEngine = (path: string, onEvent: (event: EngineEvent) => void) => Engine;

/** With more than this, a new file closes another one. */
export const MAX_MEMORY = 2 ** 31;

/** The longest time that a process can take to end when the user quits. */
const END_MS = 5000;

export const NO_PROJECT = "There is no project here. gander project new makes one";

/** A place in one of the files. */
interface Visit { path: string; place: Place }

interface ProjectOptions {
  startEngine: StartEngine;
  /** The program that the user opened, and what gander knows about its libraries. */
  saved: SavedProject;
  /** Keeps the libraries for the next time. A project of the user has its own ones. */
  save: (project: SavedProject) => Promise<void>;
  /** The project that the user made. null: there is none here. */
  own: OwnProject | null;
  crashLog: string | null;
  /** How to get to the gdbserver of the program. null: the program does not run at the start. */
  server: string | null;
  /** How many bytes the files can use. */
  maxMemory: number;
  quit: () => void;
}

/** The program and the libraries that the user went into. The screen shows one of them at a time. */
export class Project {
  /** The file on the screen. */
  active: Workspace;
  /** The file that the user opened: the one that a process runs, and that the libraries are for. */
  program: string;
  /** The calls of a crash, or those that lead to a function. */
  readonly stacks: Stacks;
  readonly libraries: Libraries;
  /** The code that runs, in the emulator or in a process. */
  readonly runner = new Runner(this);
  /** The open files. The last one is the one that was on the screen last. */
  private readonly files = new Map<string, Workspace>();
  /** The hashes of the files that were opened, by their paths. */
  private hashes: SavedProject["files"];
  private readonly history = new History<Visit>();
  private readonly listeners = new Set<() => void>();
  private version = 0;
  /** The name of the file whose versions gander compares now. */
  private updating: string | null = null;
  /** null: the program started already, or nobody asked for it. */
  private server: string | null;

  constructor(private readonly options: ProjectOptions) {
    this.server = options.server;
    this.program = options.saved.program;
    this.stacks = new Stacks(this, options.crashLog);
    this.libraries = new Libraries(this, options.saved.places);
    this.hashes = options.saved.files;
    this.active = this.fileAt(this.program);
  }

  get own(): OwnProject | null {
    return this.options.own;
  }

  quit(): void {
    this.options.quit();
  }

  /** For React: calls the listener after each change, and gives a number that is new after each one. */
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getVersion = () => this.version;

  /** Draws the screen again. */
  changed(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** Goes to an address, in the same file or in another one. */
  openLocation({ path, address }: Location): void {
    this.openFile(path).goTo(address);
  }

  /** Follows the code that runs. Its steps in one file are not places to go back to. */
  showRunning({ path, address }: Location): void {
    const file = this.active.path === path ? this.active : this.openFile(path);
    void file.showRunning(address);
  }

  /** The code ran, stopped or ended, so the variables on the screen can have other values. */
  refreshValues(): void {
    for (const file of this.files.values()) file.refreshValue();
  }

  /** The file, when it is open. */
  openedFile(path: string): Workspace | null {
    const file = this.files.get(path);
    return file?.file.kind === "open" ? file : null;
  }

  /** The program, also when another file is on the screen. */
  openProgram(): Workspace {
    return this.fileAt(this.program);
  }

  /** Shows a file where it was, or at its start the first time. */
  openFile(path: string): Workspace {
    this.leave();
    const file = this.fileAt(path);
    this.activate(file);
    return file;
  }

  /** Shows a file as if the user had started gander with it. */
  openProgramAt(path: string): void {
    this.program = path;
    this.openFile(path);
  }

  /** Lets the user choose a file of the project. */
  askFile(): void {
    if (this.own) this.active.update({ omnibox: { text: "@" } });
    else this.active.editor.say(NO_PROJECT);
  }

  /** Shows the edits that have no sure place in the new version of the file. */
  askUnplaced(): void {
    if (this.active.unplaced.length > 0) this.active.update({ omnibox: { text: "?" } });
    else this.active.editor.say(this.waitingText(this.active.path) ?? "No edit needs a place here. After a new build, a compares it with the version before");
  }

  /** Takes an edit out of the list of the file on the screen. */
  discard(unplaced: UnplacedEdit): void {
    const { active } = this;
    const failed = this.own!.discard(unplaced.edit.id);
    if (failed) return active.editor.say(failed.problem);
    active.unplaced = active.unplaced.filter((each) => each !== unplaced);
    if (active.unplaced.length === 0) active.update({ omnibox: null });
    active.editor.say(`Discarded. To take it back: gander project restore ${basename(active.path)}`);
  }

  /** What to do with the edits of earlier versions that a file does not have. null: it has them all. */
  private waitingText(path: string): string | null {
    const count = this.own?.countWaiting(path) ?? 0;
    if (count === 0) return null;
    return count === 1 ? "1 edit of an earlier version is not here. a looks for its place" : `${count} edits of earlier versions are not here. a looks for their place`;
  }

  /** Adds the file on the screen to the project with its edits. When it is there already, takes its new version and the edits that wait for a place. */
  async addActive(): Promise<void> {
    const { active, own } = this;
    const { editor, file, path } = active;
    const name = basename(path);
    if (!own) return editor.say(NO_PROJECT);
    if (file.kind !== "open") return;
    if (this.updating !== null) return editor.say(`gander compares the versions of ${this.updating} now`);
    const isUpdate = own.has(path);
    if (file.refusal === null && (!isUpdate || own.countWaiting(path) === 0)) return editor.say(`${name} is in the project already`);
    if (this.runner.isActiveIn(active)) return editor.say("End the code that runs first, with d");
    if (!isUpdate) {
      const added = await own.addFile(path);
      if ("problem" in added) return editor.say(added.problem);
      this.libraries.places = [...new Set([path, ...this.libraries.places])]; // the files of a project are libraries of each other
      return this.openAgain(active, `${name} is in the project now${added.copied > 0 ? `, with ${added.copied === 1 ? "its edit" : `its ${added.copied} edits`}` : ""}`);
    }
    this.updating = name;
    editor.say(`Comparing ${name} with the version before...`);
    const updated = await own.updateFile(path).finally(() => { this.updating = null; });
    if ("problem" in updated) return this.active.editor.say(`${name}: ${updated.problem}`);
    const { moved, left, diagnostics } = updated;
    const result = `${name}: ${moved} ${moved === 1 ? "edit" : "edits"} moved${left.length > 0 ? `, ${left.length} without a sure place, and ? shows them` : ""}`;
    this.openAgain(active, [result, ...diagnostics.map(({ problem }) => problem)].join(". "));
    const now = this.files.get(path);
    if (!now) return; // it was closed meanwhile
    now.unplaced = left;
    if (left.length > 0 && this.active === now && now.omnibox === null && now.editor.question === null) this.askUnplaced();
  }

  /** Opens a file again when its edits could not change, because now they can. The user can be in another file meanwhile. */
  private openAgain(old: Workspace, message: string): void {
    const { path, here, file } = old;
    if (this.files.get(path) === old && file.kind === "open" && file.refusal !== null) {
      if (this.runner.isActiveIn(old)) return this.active.editor.say(`${message}. To see them, end the code that runs with d, and press a again`);
      old.engine.stop();
      this.files.delete(path);
      if (this.stacks.shown?.file === old) this.stacks.close();
      const wasActive = this.active === old;
      const next = this.fileAt(path);
      if (here) next.goTo(here.at);
      if (wasActive) this.activate(next);
    }
    this.active.editor.say(message);
  }

  /** The user said where a library is. */
  libraryFound(place: string): void {
    void this.own?.addLibraries(place).then((failed) => failed && this.active.editor.say(failed.problem));
  }

  /** Keeps the project, and says when the file is not the one of the last time or does not have all its edits. */
  fileOpened(file: Workspace, { hash, refusal }: { hash: string; refusal: string | null }): void {
    const before = this.hashes[file.path];
    this.hashes = { ...this.hashes, [file.path]: hash };
    this.save();
    const { server } = this;
    this.server = null;
    if (server !== null) void this.runner.debug(server);
    if (refusal !== null && this.own?.has(file.path)) file.editor.say(`${basename(file.path)} changed after it was added. a takes the new version, and moves the names and comments to it`);
    const waiting = refusal === null && file.unplaced.length === 0 ? this.waitingText(file.path) : null; // after a, the user knows it already
    if (waiting !== null) file.editor.say(waiting);
    if (before !== undefined && before !== hash) file.editor.say(`${basename(file.path)} changed, so it does not have your names and comments for the old file`);
  }

  /** A program alone is not worth a project. */
  private save(): void {
    const { program, hashes: files, libraries: { places } } = this;
    if (this.own || (places.length === 0 && Object.keys(files).length < 2)) return;
    void this.options.save({ program, places, files }).catch((error: Error) => this.active.editor.say(`The project cannot be saved: ${error.message}`));
  }

  /** Remembers the place on the screen for `back`. */
  leave(): void {
    const { here } = this;
    if (here) this.history.leave(here);
  }

  back(): void {
    if (this.active.panel === "memory") return this.runner.memory.back();
    const visit = this.history.back(this.here);
    if (visit) this.show(visit);
  }

  forward(): void {
    const visit = this.history.forward(this.here);
    if (visit) this.show(visit);
  }

  /** Ends what runs before the engines, because a process that gander did not start must go on as it was. */
  async stop(): Promise<void> {
    const late = Promise.withResolvers<void>();
    const timer = setTimeout(late.resolve, END_MS);
    await Promise.race([this.runner.end(), late.promise]);
    clearTimeout(timer);
    for (const { engine } of this.files.values()) engine.stop();
  }

  private get here(): Visit | null {
    const { path, here } = this.active;
    return here && { path, place: here };
  }

  private show({ path, place }: Visit): void {
    const file = this.fileAt(path);
    if (file.file.kind === "open") file.show(place);
    else file.goTo(place.at); // it was closed, and its functions can be missing until the analysis ends
    this.activate(file);
  }

  private activate(file: Workspace): void {
    const { functionsShown, usesShown } = this.active;
    this.active = file;
    this.files.delete(file.path);
    this.files.set(file.path, file);
    file.update({ functionsShown, usesShown });
  }

  private fileAt(path: string): Workspace {
    const known = this.files.get(path);
    if (known) return known;
    if (process.memoryUsage().rss > this.options.maxMemory) this.closeOldest();
    const file = new Workspace(this, path, (onEvent) => this.options.startEngine(path, onEvent));
    this.files.set(path, file);
    return file;
  }

  private closeOldest(): void {
    const oldest = [...this.files.values()].find((file) => file !== this.active && file !== this.stacks.shown?.file && !this.runner.isActiveIn(file));
    if (!oldest) return;
    oldest.engine.stop();
    this.files.delete(oldest.path);
  }
}
