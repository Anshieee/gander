import { basename, dirname, resolve } from "node:path";
import type { Import, ImportLink, Module } from "../../engine/index.ts";
import type { Asked } from "../view/TextInput.tsx";
import type { Project } from "./project.ts";
import type { Workspace } from "./workspace.ts";

/** What the search for something in a library gives. */
type Found =
  | { kind: "found"; open: () => void }
  /** `library`: the right one could be in another place. */
  | { kind: "cannotOpen"; reason: string; library?: string }
  | Extract<ImportLink, { kind: "libraryNotFound" | "ambiguous" }>
  | { kind: "wrongPlace"; problem: string };

/** Something in a library that the user follows from a file. */
interface Wanted { from: Workspace; find(places: readonly string[]): Promise<Found> }

/** Follows what is in the libraries of the program. It asks where a library is when it does not find it. */
export class Libraries {
  question: (Asked & { wanted: Wanted }) | null = null;

  /** `places`: the files and folders where the libraries can be. */
  constructor(private readonly project: Project, public places: readonly string[]) {}

  /** Goes to what an import of a file is. */
  followImport(from: Workspace, imported: Import): Promise<void> {
    const { project } = this;
    return this.follow({ from, async find(places) {
      const link = await from.engine.link(imported, project.program, places);
      if ("problem" in link) return { kind: "wrongPlace", ...link };
      switch (link.kind) {
        case "linked": return { kind: "found", open: () => project.openLocation(link.target) };
        case "noAddress": return { kind: "cannotOpen", reason: `${imported.sourceName} is a thread variable of ${basename(link.path)}, and it has no address` };
        case "exportNotFound": return { kind: "cannotOpen", reason: `No library has ${imported.sourceName}` };
        case "libraryNotFound": case "ambiguous": return link;
      }
    } });
  }

  /** Finds the file of a library that a crash log names. */
  followModule(from: Workspace, module: Module, open: (path: string) => void): Promise<void> {
    const { project } = this;
    return this.follow({ from, async find(places) {
      const link = await from.engine.findModule(module, project.program, places);
      if ("problem" in link) return { kind: "wrongPlace", ...link };
      switch (link.kind) {
        case "found": return { kind: "found", open: () => open(link.path) };
        case "otherVersion": return { kind: "cannotOpen", reason: `${link.path} is not the file of the log: its build ID is different`, library: basename(module.path) };
        case "libraryNotFound": case "ambiguous": return link;
      }
    } });
  }

  /** Looks for the library in one more place. */
  answer(text: string): Promise<void> {
    return this.follow(this.question!.wanted, text);
  }

  closeQuestion(): void {
    this.question = null;
    this.project.changed();
  }

  /** `answer`: what the user wrote when gander asked for the library. */
  private async follow(wanted: Wanted, answer: string | null = null): Promise<void> {
    const { question } = this;
    const places = answer === null ? this.places : [...this.places.filter((place) => place !== resolve(answer)), resolve(answer)];
    let found = await wanted.find(places);
    const missing = found.kind === "libraryNotFound" ? found.libraries : found.kind === "cannotOpen" && found.library !== undefined ? [found.library] : [];
    if (missing.length > 0) {
      const files = await this.project.runner.getLibraries(missing);
      if (files.length > 0) found = await wanted.find([...places, ...files]);
    }
    if (this.question !== question) return; // it was closed meanwhile
    if (found.kind !== "wrongPlace") this.places = places;
    this.question = this.ask(wanted, found, answer);
    if (found.kind === "found" && answer !== null) this.project.libraryFound(resolve(answer));
    if (found.kind === "found") found.open();
    if (found.kind === "cannotOpen") wanted.from.editor.say(found.reason);
    this.project.changed();
  }

  private ask(wanted: Wanted, found: Found, answer: string | null): Libraries["question"] {
    switch (found.kind) {
      case "found": case "cannotOpen": return null;
      case "wrongPlace": return { wanted, title: this.question?.title ?? "Folder or file of the libraries", text: answer ?? this.places.at(-1) ?? "", problem: found.problem };
      case "libraryNotFound": {
        const libraries = found.libraries.join(" or ");
        return { wanted, title: `Folder or file of ${libraries}`, text: answer ?? dirname(this.project.program), problem: answer === null ? null : `${libraries} is not there` };
      }
      case "ambiguous":
        return { wanted, title: `File of ${found.library}`, text: found.candidates[0]!, problem: `These files have the name, and they are different: ${found.candidates.join(", ")}` };
    }
  }
}
