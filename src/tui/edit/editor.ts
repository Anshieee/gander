import type { Edit, Editor as Author } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { Workspace } from "../model/workspace.ts";
import type { Asked } from "../view/TextInput.tsx";

/** What the input for a name or a comment asks. Its text is the one that it has now, and no text takes it away. */
export interface Question extends Asked {
  kind: Edit["kind"];
  at: Address;
}

/** A name that gander made up from the address is not worth editing. */
const realName = (name: string) => (/^sub_[0-9a-f]+$/.test(name) ? "" : name);

/** Changes names and comments, and says what happened. */
export class Editor {
  question: Question | null = null;
  /** For the bar at the bottom, until the next key. */
  message: string | null = null;

  constructor(private readonly workspace: Workspace) {}

  /** The input opens at once, with what is already on the screen, because the next keys are for it. */
  askName(): void {
    const target = this.nameTarget();
    if (target) this.ask({ ...target, kind: "name", title: `Name of ${hex(target.at)}` });
  }

  askComment(): void {
    const target = this.commentTarget();
    if (target) this.ask({ ...target, kind: "comment", title: `Comment at ${hex(target.at)}` });
  }

  async answer(text: string): Promise<void> {
    const question = this.question!;
    if (text.trim() === question.text) return this.close();
    const { engine } = this.workspace;
    const result = await (question.kind === "name" ? engine.rename(question.at, text.trim()) : engine.comment(question.at, text.trim()));
    if (this.question !== question) return; // it was closed meanwhile, and the edit is made
    if ("problem" in result) return this.ask({ ...question, ...result });
    this.close();
    this.workspace.reload();
  }

  clearMessage(): void {
    if (this.message === null) return;
    this.message = null;
    this.workspace.update({});
  }

  close(): void {
    this.question = null;
    this.workspace.update({});
  }

  async undo(by: Author): Promise<void> {
    this.sayEdit(await this.workspace.engine.undo(by), "Undid", "There is nothing to undo");
  }

  async redo(by: Author): Promise<void> {
    this.sayEdit(await this.workspace.engine.redo(by), "Did again", "There is nothing to do again");
  }

  private ask(question: Omit<Question, "problem"> & { problem?: string }): void {
    this.question = { problem: null, ...question };
    this.workspace.update({});
  }

  say(message: string): void {
    this.message = message;
    this.workspace.update({});
  }

  private sayEdit(edit: Edit | null, done: string, nothing: string): void {
    this.workspace.reload();
    this.say(edit ? `${done}: ${edit.kind} of ${hex(edit.address)}, ${edit.value ?? "taken away"}` : nothing);
  }

  /** The thing that the selected row names. In a row that names nothing, the function or the variable on screen. */
  private nameTarget(): { at: Address; text: string } | null {
    const { panel, functions, listing, value, data, current, here } = this.workspace;
    if (panel === "functions") return functions.selected && { at: functions.selected.address, text: realName(functions.selected.name) };
    if (current?.kind === "value") return value.page && { at: current.variable, text: value.page.name ?? "" };
    if (current?.kind === "data") {
      const names = data.selected?.names ?? [];
      const exact = names.find(({ at }) => at === here!.at);
      const found = exact ?? (here === current ? undefined : names[0]);
      return { at: found?.at ?? here!.at, text: found?.name ?? "" };
    }
    if (!current || !listing.page || listing.moving) return null;
    const reference = panel === "main" && listing.selected?.kind === "instruction" ? listing.selected.reference : null;
    if (reference?.kind === "function" || reference?.kind === "symbol") return { at: reference.address, text: realName(reference.name) };
    if (reference?.kind === "address" && listing.selected?.kind === "instruction" && listing.selected.goesTo?.kind !== "code") return { at: reference.address, text: "" };
    return { at: current.function, text: realName(listing.page.name) };
  }

  /** The selected row of the centre. */
  private commentTarget(): { at: Address; text: string } | null {
    const { listing, value, data, current, here } = this.workspace;
    if (!current || !here) return null;
    if (current.kind === "code") return listing.selected && !listing.moving ? { at: here.at, text: listing.selected.comment ?? "" } : null;
    const comments = (current.kind === "value" ? value.selected : data.selected)?.comments ?? [];
    const found = comments.find(({ at }) => at === here.at) ?? (here === current ? undefined : comments[0]);
    return { at: found?.at ?? here.at, text: found?.comment ?? "" };
  }
}
