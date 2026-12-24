import { splitOperands } from "../../decoder/index.ts";
import type { DataLine, Engine, EngineEvent, FunctionListing, FunctionRow, ListingLine, Place, Progress } from "../../engine/index.ts";
import type { Address, Diagnostic } from "../../shared/index.ts";
import { History } from "./history.ts";
import { ScrollList } from "./scrollList.ts";

type CodePlace = Extract<Place, { kind: "code" }>;

/** "main": the code or the data, in the centre. */
export type Panel = "functions" | "main";

export type FileState =
  | { kind: "opening" }
  | { kind: "failed"; problem: string }
  /** `start`: the entry point. null: the file has nothing in memory. */
  | { kind: "open"; start: Place | null; diagnostics: readonly Diagnostic[]; progress: Progress };

/** What the screen shows: one file, a function or data in the centre, and the panel that gets the keys. */
export class Workspace {
  file: FileState = { kind: "opening" };
  panel: Panel = "main";
  functionsShown = true;
  omniboxOpen = false;
  /** The register to show in all the instructions, as `splitOperands` calls it. */
  register: string | null = null;
  readonly engine: Engine;
  readonly functions: ScrollList<FunctionRow>;
  readonly listing: ScrollList<ListingLine, FunctionListing>;
  readonly data: ScrollList<DataLine>;
  /** What is in the centre: where the user went last. `here` also knows where the cursor moved to. */
  current: Place | null = null;
  /** For the data. It depends on the width of the screen. */
  bytesPerRow = 16;
  private readonly history = new History<Place>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  /** `quit` ends the program. */
  constructor(start: (onEvent: (event: EngineEvent) => void) => Engine, readonly quit: () => void) {
    this.engine = start((event) => this.handle(event));
    this.functions = new ScrollList((around, margin) => this.engine.functions(around, margin), () => this.changed());
    this.listing = new ScrollList((at, margin) => this.engine.listing((this.current as CodePlace).function, at, margin), () => this.changed());
    this.data = new ScrollList((at, margin) => this.engine.data(this.current!.at, at, margin, this.bytesPerRow), () => this.changed());
  }

  /** For React: calls the listener after each change, and gives a number that is new after each one. */
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getVersion = () => this.version;

  /** Changes what this object shows, and draws it. */
  update(change: Partial<Pick<Workspace, "panel" | "functionsShown" | "omniboxOpen" | "register">>): void {
    Object.assign(this, change);
    this.changed();
  }

  /** The list that gets the keys. */
  get activeList() {
    return this.panel === "functions" ? this.functions : this.mainList;
  }

  private get mainList() {
    return this.current?.kind === "data" ? this.data : this.listing;
  }

  /** The place that is selected now. */
  get here(): Place | null {
    const { current } = this;
    if (!current || this.mainList.moving) return current;
    if (current.kind === "code") return { ...current, at: this.listing.cursor };
    const rowOf = (at: Address) => at / BigInt(this.bytesPerRow);
    // The place is in the selected row, unless the user moved to another one.
    return rowOf(current.at) === rowOf(this.data.cursor) ? current : { kind: "data", at: this.data.cursor, size: 1 };
  }

  setBytesPerRow(count: number): void {
    if (count === this.bytesPerRow) return;
    this.current = this.here;
    this.bytesPerRow = count;
    if (this.current?.kind === "data") void this.data.show(this.current.at);
  }

  /** Goes to a place, and remembers this one for `back`. */
  open(place: Place): void {
    if (this.here) this.history.leave(this.here);
    this.show(place);
  }

  openStart(): void {
    if (this.file.kind === "open" && this.file.start) this.open(this.file.start);
  }

  /** Goes to what the selected row of the panel refers to. */
  follow(): void {
    const place = this.selectedTarget();
    if (place) this.open(place);
  }

  /** Goes from the code to its bytes, or from bytes to the code that has them. */
  async switchView(): Promise<void> {
    if (!this.here) return;
    const { kind, at } = this.here;
    if (kind === "code") {
      const row = this.listing.selected;
      return this.open({ kind: "data", at, size: row?.kind === "instruction" ? row.bytes.length : row?.size ?? 1 });
    }
    const place = await this.engine.locate(at);
    if (place?.kind === "code") this.open(place);
  }

  /** Selects one byte of the data. */
  selectByte(at: Address): void {
    this.current = { kind: "data", at, size: 1 };
    this.panel = "main";
    this.data.select(at);
  }

  back(): void {
    const place = this.here && this.history.back(this.here);
    if (place) this.show(place);
  }

  forward(): void {
    const place = this.here && this.history.forward(this.here);
    if (place) this.show(place);
  }

  /** Highlights each register of the selected instruction in turn, and then none. */
  highlightNextRegister(): void {
    const { selected } = this.listing;
    if (selected?.kind !== "instruction") return;
    const registers = splitOperands(selected.text.operands).flatMap((part) => (part.kind === "register" ? part.register : []));
    const next = registers.lastIndexOf(this.register ?? "") + 1;
    this.update({ register: registers[next] ?? null });
  }

  private selectedTarget(): Place | null {
    if (this.panel === "functions") {
      const start = this.functions.selected?.address;
      return start === undefined ? null : { kind: "code", function: start, at: start };
    }
    if (this.current?.kind === "data") return this.data.selected?.pointers.find(({ goesTo }) => goesTo)?.goesTo ?? null;
    return this.listing.selected?.goesTo ?? null;
  }

  private show(place: Place): void {
    this.current = place;
    this.panel = "main";
    void this.mainList.show(place.at);
    if (place.kind === "code") void this.functions.show(place.function);
  }

  private handle(event: EngineEvent): void {
    switch (event.kind) {
      case "failed":
        this.file = event;
        break;
      case "opened":
        this.file = { ...event, kind: "open", progress: { functions: 0, done: false } };
        if (event.start) this.show(event.start);
        break;
      case "progress":
        if (this.file.kind === "open") this.file.progress = event.progress;
        void this.functions.refresh();
        if (this.current) void this.mainList.refresh();
        break;
    }
    this.changed();
  }

  private changed(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}
