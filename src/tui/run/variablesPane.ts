import type { VariableRow } from "../../engine/index.ts";
import { SIDE_WIDTH } from "../model/layout.ts";
import type { Project } from "../model/project.ts";

/** The arguments and the local variables of the selected call. */
export class VariablesPane {
  /** null: gander knows nothing about them. */
  rows: readonly VariableRow[] | null = null;
  /** The paths of the open ones of each function, which stay open in the next call to it. */
  private readonly opened = new Map<string, Set<string>>();
  private asked = 0;

  constructor(private readonly project: Project) {}

  /** Reads them again, because the code or the selected call changed. */
  async refresh(): Promise<void> {
    const asked = ++this.asked;
    const { file, view, call } = this.project.runner;
    const rows = !file || !view || view.ended ? null : await file.engine.variables({ call, opened: [...this.openedNow], columns: SIDE_WIDTH - 5 });
    if (asked !== this.asked) return; // the user already asked for something else
    this.rows = rows;
    this.project.changed();
  }

  /** Opens or closes a value with parts. */
  async toggle(path: string): Promise<void> {
    const opened = this.openedNow;
    if (!opened.delete(path)) opened.add(path);
    await this.refresh();
  }

  private get openedNow(): Set<string> {
    const { view, call } = this.project.runner;
    const name = view!.calls[call]?.where.replace(/\+0x[0-9a-f]+$/, "") ?? "";
    let opened = this.opened.get(name);
    if (!opened) this.opened.set(name, opened = new Set());
    return opened;
  }
}
