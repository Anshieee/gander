import type { Engine, EngineEvent, Location, Place } from "../../engine/index.ts";
import { Stacks } from "../stacks/stacks.ts";
import { History } from "./history.ts";
import { Libraries } from "./libraries.ts";
import { Workspace } from "./workspace.ts";

export type StartEngine = (path: string, onEvent: (event: EngineEvent) => void) => Engine;

/** With more than this, a new file closes another one. */
export const MAX_MEMORY = 2 ** 31;

/** A place in one of the files. */
interface Visit { path: string; place: Place }

interface ProjectOptions {
  startEngine: StartEngine;
  /** The file that the user opened. */
  program: string;
  /** The files and folders where its libraries can be. */
  places: readonly string[];
  crashLog: string | null;
  /** How many bytes the files can use. */
  maxMemory: number;
  quit: () => void;
}

/** The program and the libraries that the user went into. The screen shows one of them at a time. */
export class Project {
  /** The file on the screen. */
  active: Workspace;
  /** The calls of a crash, or those that lead to a function. */
  readonly stacks: Stacks;
  readonly libraries: Libraries;
  /** The open files. The last one is the one that was on the screen last. */
  private readonly files = new Map<string, Workspace>();
  private readonly history = new History<Visit>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(private readonly options: ProjectOptions) {
    this.stacks = new Stacks(this, options.crashLog);
    this.libraries = new Libraries(this, options.places);
    this.active = this.fileAt(options.program);
  }

  get program(): string {
    return this.options.program;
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

  /** Shows a file where it was, or at its start the first time. */
  openFile(path: string): Workspace {
    this.leave();
    const file = this.fileAt(path);
    this.activate(file);
    return file;
  }

  /** Remembers the place on the screen for `back`. */
  leave(): void {
    const { here } = this;
    if (here) this.history.leave(here);
  }

  back(): void {
    const visit = this.history.back(this.here);
    if (visit) this.show(visit);
  }

  forward(): void {
    const visit = this.history.forward(this.here);
    if (visit) this.show(visit);
  }

  stop(): void {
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
    const oldest = [...this.files.values()].find((file) => file !== this.active && file !== this.stacks.shown?.file && !file.runner.view);
    if (!oldest) return;
    oldest.engine.stop();
    this.files.delete(oldest.path);
  }
}
