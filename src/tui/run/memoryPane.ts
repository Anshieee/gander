import type { Address } from "../../shared/index.ts";
import type { Location, MemoryRow, MemoryView } from "../../engine/index.ts";
import { History } from "../model/history.ts";
import type { Project } from "../model/project.ts";
import { BY_ADDRESS, ScrollList } from "../model/scrollList.ts";

const NOTHING: MemoryView = { first: 0, total: 0, rows: [], region: "" };

/** The memory of the code that runs, below the code. It stays in its place while the code runs. */
export class MemoryPane {
  /** null: it is closed. */
  at: Address | null = null;
  readonly list: ScrollList<MemoryRow, Address, MemoryView>;
  private readonly history = new History<Address>();
  private bytesPerRow = 16;

  constructor(private readonly project: Project) {
    this.list = new ScrollList(BY_ADDRESS, async (around, margin) => {
      const { file } = project.runner;
      return (this.at === null ? null : await file?.engine.memory(this.at, around, margin, this.bytesPerRow)) ?? NOTHING; // it answers when the code stops
    }, () => project.changed());
  }

  setBytesPerRow(count: number): void {
    if (count === this.bytesPerRow) return;
    this.bytesPerRow = count;
    if (this.at !== null) void this.list.show(this.list.cursor);
  }

  /** Goes to what a value of the program points to, such as "0x7ffe10" or "rsp+0x20": code in the listing, and anything else here. */
  async follow(value: string): Promise<void> {
    const { runner } = this.project;
    if (!runner.file || runner.isRunning) return;
    const found = await runner.file.engine.findInRun(value);
    if ("problem" in found) this.project.active.editor.say(found.problem);
    else if (found.kind === "code") runner.followCode(found, () => void this.follow(value));
    else this.open(found.at);
  }

  /** Shows the bytes that a place of a file has now. false: the code that runs does not have the file. */
  async openPlace(at: Location): Promise<boolean> {
    const { runner } = this.project;
    if (!runner.file || runner.isRunning || runner.view?.ended !== false) return false;
    const found = await runner.file.engine.findInRun(at);
    if ("problem" in found || found.kind === "code") return false;
    this.open(found.at);
    return true;
  }

  /** What the first pointer of the selected row points to. */
  followRow(): void {
    const pointer = this.list.selected?.pointers[0];
    if (pointer) void this.follow(pointer.value);
  }

  /** Goes to the place before this one. From the first one, closes the memory. */
  back(): void {
    const before = this.history.back(null);
    if (before === null) return this.close();
    this.show(before);
  }

  /** Shows the top of the stack, or closes the memory. */
  toggle(): void {
    if (this.at !== null) return this.close();
    if (!this.project.runner.view) return this.project.active.editor.say("Only code that runs has memory to show");
    void this.follow("rsp");
  }

  /** The code stopped again. */
  refresh(): void {
    if (this.at !== null) void this.list.refresh();
  }

  close(): void {
    this.at = null;
    while (this.history.back(null) !== null); // the next time starts again
    if (this.project.active.panel === "memory") this.project.active.panel = "main";
    this.project.changed();
  }

  private open(at: Address): void {
    if (this.at !== null) this.history.leave(this.list.cursor);
    this.show(at);
  }

  private show(at: Address): void {
    this.at = at;
    this.project.active.panel = "memory";
    void this.list.show(at);
  }
}
