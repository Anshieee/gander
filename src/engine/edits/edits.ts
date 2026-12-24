import type { Address } from "../../shared/index.ts";
import type { Edit, EditFile, Editor, NewEdit } from "./editFile.ts";

/** The names, comments and marks that the user and agents gave, and how to go back. */
export class Edits {
  /** The edit that counts for each address. */
  private readonly current: Record<Edit["kind"], Map<Address, Edit>> = { name: new Map(), comment: new Map(), mark: new Map() };
  private all: Edit[] = [];

  /** null: it keeps them only in memory. */
  constructor(private readonly file: EditFile | null = null) {
    this.refresh();
  }

  get names(): ReadonlyMap<Address, Edit> {
    return this.current.name;
  }

  get comments(): ReadonlyMap<Address, Edit> {
    return this.current.comment;
  }

  get marks(): ReadonlyMap<Address, Edit> {
    return this.current.mark;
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
    return this.write(() => {
      const before = this.current[edit.kind].get(edit.address);
      if (edit.by === "agent" && before?.by === "user") return { problem: `the user already gave it the ${edit.kind} ${JSON.stringify(before.value)}` };
      const isSame = (before?.value ?? null) === edit.value && (edit.kind !== "mark" || !before || before.reason === edit.reason);
      if (isSame) return { problem: edit.value === null ? `it has no ${edit.kind} to take away` : `it already has that ${edit.kind}` };
      const added = this.file?.add(edit) ?? { ...edit, id: this.all.length + 1, time: Date.now(), undone: false };
      this.all.push(added);
      this.apply(added);
      return added;
    });
  }

  /** Undoes the last edit of the user or of the agents. null: there is none. */
  undo(by: Editor): Edit | null {
    return this.write(() => this.setUndone(this.all.findLast((edit) => edit.by === by && !edit.undone), true));
  }

  /** Does the last undone edit again. null: there is none, or there is a newer edit. */
  redo(by: Editor): Edit | null {
    return this.write(() => {
      const last = this.all.findLastIndex((edit) => edit.by === by && !edit.undone);
      return this.setUndone(this.all.find((edit, i) => i > last && edit.by === by), false);
    });
  }

  private setUndone(edit: Edit | undefined, undone: boolean): Edit | null {
    if (!edit) return null;
    this.file?.setUndone(edit.id, undone);
    edit.undone = undone;
    this.current[edit.kind].delete(edit.address);
    for (const other of this.all) if (other.kind === edit.kind && other.address === edit.address) this.apply(other);
    return edit;
  }

  private apply(edit: Edit): void {
    if (edit.undone) return;
    if (edit.value === null) this.current[edit.kind].delete(edit.address);
    else this.current[edit.kind].set(edit.address, edit);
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
