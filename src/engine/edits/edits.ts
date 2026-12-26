import type { Address } from "../../shared/index.ts";
import { type Corrections, CORRECTION_KINDS, isCorrection, parseTargets } from "../corrections/corrections.ts";
import type { AddressEdit, Edit, EditFile, Editor, NewEdit, PrototypeEdit, TypeEdit } from "./editFile.ts";

/** What the messages call it. */
const wordOf = ({ kind }: NewEdit) => (isCorrection(kind) ? "correction" : kind);

/** What the edit is about: an address, or the name of a type. */
const keyOf = (edit: NewEdit) => (edit.kind === "type" ? edit.name : edit.address);

/** What the user and agents wrote, and how to go back. */
export class Edits {
  /** The edit that counts for each subject. */
  private readonly current = { name: new Map<Address, AddressEdit>(), comment: new Map<Address, AddressEdit>(), mark: new Map<Address, AddressEdit>(), returns: new Map<Address, AddressEdit>(), start: new Map<Address, AddressEdit>(), targets: new Map<Address, AddressEdit>(), prototype: new Map<Address, PrototypeEdit>(), type: new Map<string, TypeEdit>() };
  private all: Edit[] = [];
  private readonly objects = new Map<string, Uint8Array<ArrayBuffer>>();

  /**
   * `file`: null keeps them only in memory. `root`: the folder of the project, where the paths of headers start. `refusal`: why
   * nobody can change them here.
   */
  constructor(private readonly file: EditFile | null = null, readonly root: string | null = null, readonly refusal: string | null = null) {
    this.refresh();
  }

  get names(): ReadonlyMap<Address, AddressEdit> {
    return this.current.name;
  }

  get comments(): ReadonlyMap<Address, AddressEdit> {
    return this.current.comment;
  }

  get marks(): ReadonlyMap<Address, AddressEdit> {
    return this.current.mark;
  }

  /** The ones that change the analysis, in order of address. */
  get corrected(): readonly AddressEdit[] {
    return CORRECTION_KINDS.flatMap((kind) => [...this.current[kind].values()]).sort((a, b) => (a.address < b.address ? -1 : a.address > b.address ? 1 : 0));
  }

  /** What an analysis that starts now has to use. */
  get corrections(): Corrections {
    const { returns, start, targets } = this.current;
    return {
      returns: new Map([...returns].map(([at, { value }]) => [at, value === "always"])),
      starts: new Map([...start].map(([at, { value }]) => [at, value === "yes"])),
      targets: new Map([...targets].map(([at, { value }]) => [at, parseTargets(value!)])),
    };
  }

  /** What functions take and return, in C, in the order in which they were declared. */
  get prototypes(): ReadonlyMap<Address, PrototypeEdit> {
    return this.current.prototype;
  }

  /** The types in C, by name. */
  get types(): ReadonlyMap<string, TypeEdit> {
    return this.current.type;
  }

  /** All that was done, also what is undone. The oldest first. */
  get history(): readonly Edit[] {
    return this.all;
  }

  /** Reads what another gander wrote. Says whether there was something. */
  refresh(): boolean {
    if (!this.file?.hasNews()) return false;
    this.all = this.file.all();
    for (const edits of Object.values(this.current)) edits.clear();
    for (const edit of this.all) this.apply(edit);
    return true;
  }

  /** An agent does not replace what the user said, and then the problem says what that is. */
  add(edit: NewEdit): Edit | { problem: string } {
    const added = this.addAll([edit]);
    return "problem" in added ? added : added[0]!;
  }

  /** All of them, or none when there is a problem. The ones that change nothing are left out, and it is a problem when all do. */
  addAll(edits: readonly NewEdit[]): readonly Edit[] | { problem: string } {
    if (this.refusal !== null) return { problem: this.refusal };
    return this.write(() => {
      const problems = edits.map((edit) => this.problemWith(edit));
      const refused = problems.find((problem) => problem?.kind === "refused") ?? (problems.includes(null) ? null : problems[0]);
      if (refused) return { problem: refused.problem };
      return edits.filter((_, i) => problems[i] === null).map((edit) => {
        const added: Edit = this.file?.add(edit) ?? { ...edit, id: this.all.length + 1, time: Date.now(), undone: false, discarded: false };
        this.all.push(added);
        this.apply(added);
        return added;
      });
    });
  }

  /** The object file that the compiler made from the declarations, by its key. */
  compiled(key: string): Uint8Array<ArrayBuffer> | null {
    return this.objects.get(key) ?? this.file?.compiled(key) ?? null;
  }

  keepCompiled(key: string, object: Uint8Array<ArrayBuffer>): void {
    this.objects.set(key, object);
    this.file?.write(() => this.file!.keepCompiled(key, object));
  }

  /** Undoes the last edit of the user or of the agents. null: there is none. */
  undo(by: Editor): Edit | { problem: string } | null {
    if (this.refusal !== null) return { problem: this.refusal };
    return this.write(() => this.setUndone(this.all.findLast((edit) => edit.by === by && !edit.undone), true));
  }

  /** Does the last undone edit again. null: there is none, or there is a newer edit. */
  redo(by: Editor): Edit | { problem: string } | null {
    if (this.refusal !== null) return { problem: this.refusal };
    return this.write(() => {
      const last = this.all.findLastIndex((edit) => edit.by === by && !edit.undone);
      return this.setUndone(this.all.find((edit, i) => i > last && edit.by === by), false);
    });
  }

  private setUndone(edit: Edit | undefined, undone: boolean): Edit | null {
    if (!edit) return null;
    this.file?.setUndone(edit.id, undone);
    edit.undone = undone;
    this.currentOf(edit.kind).delete(keyOf(edit));
    for (const other of this.all) if (other.kind === edit.kind && keyOf(other) === keyOf(edit)) this.apply(other);
    return edit;
  }

  private problemWith(edit: NewEdit): { kind: "refused" | "same"; problem: string } | null {
    const before = this.currentOf(edit.kind).get(keyOf(edit));
    if (edit.by === "agent" && before?.by === "user") return { kind: "refused", problem: `the user already gave it the ${wordOf(edit)} ${JSON.stringify(before.value)}` };
    const isSame = (before?.value ?? null) === edit.value && (edit.kind !== "mark" || !before || before.reason === edit.reason);
    return isSame ? { kind: "same", problem: edit.value === null ? `it has no ${wordOf(edit)} to take away` : `it already has that ${wordOf(edit)}` } : null;
  }

  private apply(edit: Edit): void {
    if (edit.undone) return;
    if (edit.value === null) this.currentOf(edit.kind).delete(keyOf(edit));
    else this.currentOf(edit.kind).set(keyOf(edit), edit);
  }

  private currentOf(kind: Edit["kind"]): Map<Address | string, Edit> {
    return this.current[kind] as Map<Address | string, Edit>;
  }

  /** Decides with what is on the disk, and not with what another gander changed meanwhile. */
  private write<T>(work: () => T): T {
    if (!this.file) return work();
    return this.file.write(() => {
      this.refresh();
      return work();
    });
  }
}
