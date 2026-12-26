import type { CorrectionKind, Edit, Editor as Author, EngineEvent, Mark, MeantMember } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { Workspace } from "../model/workspace.ts";
import type { Asked } from "../view/TextInput.tsx";

/**
 * What the input for a name or a comment asks. Its text is the one that it has now, and no text takes it away.
 * For a mark, it asks why the function is suspicious, and the answer can be empty. A prototype is in C, and types can come with it.
 */
export interface Question extends Asked {
  subject: { kind: Exclude<Edit["kind"], "type" | CorrectionKind>; at: Address } | { kind: "targets"; at: Address } | { kind: "header" } | { kind: "field"; record: string; offset: number };
  /** The text is what gander proposes, and not what there is. */
  isGuess?: boolean;
}

/** A name that gander made up from the address is not worth editing. */
const realName = (name: string) => (/^sub_[0-9a-f]+$/.test(name) ? "" : name);

/** Changes names, comments, marks and declarations, and says what happened. */
export class Editor {
  question: Question | null = null;
  /** For the bar at the bottom, until the next key. */
  message: string | null = null;

  constructor(private readonly workspace: Workspace) {}

  /** The input opens at once, with what is already on the screen, because the next keys are for it. */
  askName(): void {
    const { panel, listing } = this.workspace;
    const member = panel === "main" && !listing.moving && listing.selected?.kind === "instruction" ? listing.selected.meaning?.member : null;
    if (member) return this.askField(member);
    const target = this.nameTarget();
    if (target) this.ask({ text: target.text, subject: { kind: "name", at: target.at }, title: `Name of ${hex(target.at)}` });
  }

  /** An unknown member needs a type, and the size that the code uses is the first guess. */
  private askField({ record, offset, name, size }: MeantMember): void {
    const at = offset.toString(16);
    const type = new Map([[1, "char"], [2, "short"], [4, "int"], [8, "long"]]).get(size);
    const isKnown = name !== null && !/^_[0-9a-f]+$/.test(name);
    const guess = type ? `${type} field_${at}` : `char field_${at}[${size}]`;
    this.ask({ subject: { kind: "field", record, offset }, title: isKnown ? `Name of ${record}->${name}` : `Member of ${record} at 0x${at}, in C`, text: isKnown ? name : guess, isGuess: !isKnown });
  }

  askComment(): void {
    const target = this.commentTarget();
    if (target) this.ask({ text: target.text, subject: { kind: "comment", at: target.at }, title: `Comment at ${hex(target.at)}` });
  }

  /** For the function in the centre. */
  askPrototype(): void {
    const { current, listing: { page, moving } } = this.workspace;
    if (current?.kind !== "code" || !page || moving) return this.say("Only a function can have a declaration");
    this.ask({ subject: { kind: "prototype", at: current.function }, title: `What ${page.name} takes and returns, in C`, text: page.prototype ?? page.signature ?? "" });
  }

  /** Says the opposite about the function: that it never returns, or that it does. */
  async toggleFunctionReturns(): Promise<void> {
    const target = this.markTarget();
    if (!target) return this.say("Only a function or a call can return");
    this.sayProblem(await this.workspace.engine.toggleReturns(target.at));
  }

  async toggleCallReturns(): Promise<void> {
    const row = this.selectedInstruction();
    if (row?.text.mnemonic !== "call") return this.say("The selected row is not a call");
    this.sayProblem(await this.workspace.engine.toggleReturns(row.address));
  }

  async toggleStart(): Promise<void> {
    const { panel, functions, here } = this.workspace;
    const at = panel === "functions" ? functions.selected?.address : here?.at;
    if (at !== undefined) this.sayProblem(await this.workspace.engine.toggleStart(at));
  }

  askTargets(): void {
    const row = this.selectedInstruction();
    if (row?.text.mnemonic !== "jmp") return this.say("The selected row is not a jump that the program computes");
    const found = row.reference?.kind === "switch" ? row.reference.switch.targets.map(hex).join(" ") : "";
    this.ask({ subject: { kind: "targets", at: row.address }, title: "Targets of the jump, or a table such as table:0x4a2000:60", text: row.corrected.find(({ kind }) => kind === "targets")?.value ?? found });
  }

  /** Says what a correction changed. The code on the screen can be in another function now, or in none, and data can be a function. */
  async showCorrected({ functions, text }: Extract<EngineEvent, { kind: "corrected" }>): Promise<void> {
    const { here, current, engine, file } = this.workspace;
    if (file.kind === "open") file.progress = { functions, done: true };
    this.say(text);
    const place = here && (await engine.locate(here.at));
    if (this.workspace.current !== current) return; // the user went somewhere else
    const isOther = current?.kind === "code" ? place?.kind !== "code" || place.function !== current.function : current?.kind === "data" && place?.kind === "code" && place.function === here?.at;
    if (place && isOther) this.workspace.show(place);
    this.workspace.reload();
  }

  private selectedInstruction() {
    const { panel, listing } = this.workspace;
    return panel === "main" && !listing.moving && listing.selected?.kind === "instruction" ? listing.selected : null;
  }

  /** What a correction changes comes later, from the analysis. */
  private sayProblem(result: Edit | { problem: string }): void {
    if ("problem" in result) return this.say(result.problem);
    this.workspace.reload();
  }

  askHeader(): void {
    this.ask({ subject: { kind: "header" }, title: "Header, such as openssl/ssl.h -I /home/me/include", text: "" });
  }

  async answer(text: string): Promise<void> {
    const question = this.question!;
    if (question.subject.kind !== "mark" && !question.isGuess && text.trim() === question.text) return this.close();
    const result = await this.write(question.subject, text.trim());
    if (this.question !== question) return; // it was closed meanwhile, and the edit is made
    if ("problem" in result) return this.ask({ ...question, ...result });
    this.close();
    this.workspace.reload();
  }

  /** Takes away the mark when the function already has it. */
  async toggleMark(mark: Mark): Promise<void> {
    const target = this.markTarget();
    if (!target) return this.say("Only a function can have a mark");
    const isOn = target.mark === mark;
    if (mark === "suspicious" && !isOn) return this.ask({ subject: { kind: "mark", at: target.at }, title: `Why ${target.name} is suspicious`, text: "" });
    const result = await this.workspace.engine.mark(target.at, isOn ? null : mark, null);
    if ("problem" in result) return this.say(result.problem);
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

  private sayEdit(edit: Edit | { problem: string } | null, done: string, nothing: string): void {
    if (edit && "problem" in edit) return this.say(edit.problem);
    this.workspace.reload();
    this.say(edit ? `${done}: ${edit.kind} ${edit.kind === "type" ? edit.name : `of ${hex(edit.address)}`}, ${edit.value ?? "taken away"}` : nothing);
  }

  private write(subject: Question["subject"], text: string): Promise<Edit | readonly Edit[] | { problem: string }> {
    const { engine } = this.workspace;
    switch (subject.kind) {
      case "name": return engine.rename(subject.at, text);
      case "comment": return engine.comment(subject.at, text);
      case "mark": return engine.mark(subject.at, "suspicious", text || null);
      case "prototype": return engine.declare(subject.at, text);
      case "targets": return engine.targets(subject.at, text);
      case "header": return engine.include(text);
      case "field": return engine.field(subject.record, subject.offset, text);
    }
  }

  /** The function that is selected in the list, or the one in the centre. */
  private markTarget(): { at: Address; name: string; mark: Mark | null } | null {
    const { panel, functions, listing, current } = this.workspace;
    if (panel === "functions") return functions.selected && { at: functions.selected.address, name: functions.selected.name, mark: functions.selected.mark?.mark ?? null };
    if (current?.kind !== "code" || !listing.page || listing.moving) return null;
    return { at: current.function, name: listing.page.name, mark: listing.page.mark?.mark ?? null };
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
    if ((reference?.kind === "address" || reference?.kind === "inside" || reference?.kind === "number") && listing.selected?.kind === "instruction" && listing.selected.goesTo?.kind !== "code") return { at: reference.address, text: "" };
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
