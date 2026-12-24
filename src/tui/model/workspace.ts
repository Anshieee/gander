import { splitOperands } from "../../decoder/index.ts";
import type { Engine, EngineEvent, FunctionListing, FunctionRow, ListingLine, Place, Progress } from "../../engine/index.ts";
import type { Diagnostic } from "../../shared/index.ts";
import { History } from "./history.ts";
import { ScrollList } from "./scrollList.ts";

export type Panel = "functions" | "listing";

export type FileState =
  | { kind: "opening" }
  | { kind: "failed"; problem: string }
  /** `start`: the entry point. null: the file has no code. */
  | { kind: "open"; start: Place | null; diagnostics: readonly Diagnostic[]; progress: Progress };

/** What the screen shows: one file, the function in the centre, and the panel that gets the keys. */
export class Workspace {
  file: FileState = { kind: "opening" };
  panel: Panel = "listing";
  functionsShown = true;
  omniboxOpen = false;
  /** The register to show in all the instructions, as `splitOperands` calls it. */
  register: string | null = null;
  readonly engine: Engine;
  readonly functions: ScrollList<FunctionRow>;
  readonly listing: ScrollList<ListingLine, FunctionListing>;
  /** The function in the centre. */
  private current: Place | null = null;
  private readonly history = new History<Place>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  /** `quit` ends the program. */
  constructor(start: (onEvent: (event: EngineEvent) => void) => Engine, readonly quit: () => void) {
    this.engine = start((event) => this.handle(event));
    this.functions = new ScrollList((around, margin) => this.engine.functions(around, margin), () => this.changed());
    this.listing = new ScrollList((at, margin) => this.engine.listing({ function: this.current!.function, at }, margin), () => this.changed());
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

  /** Goes to a place, and remembers this one for `back`. */
  open(place: Place): void {
    if (this.current) this.history.leave(this.here(this.current));
    this.show(place);
  }

  openStart(): void {
    if (this.file.kind === "open" && this.file.start) this.open(this.file.start);
  }

  /** Goes to what the selected row of the panel refers to. */
  follow(): void {
    const { selected } = this.panel === "functions" ? this.functions : this.listing;
    if (!selected) return;
    const place = "goesTo" in selected ? selected.goesTo : { function: selected.address, at: selected.address };
    if (place) this.open(place);
  }

  back(): void {
    const place = this.current && this.history.back(this.here(this.current));
    if (place) this.show(place);
  }

  forward(): void {
    const place = this.current && this.history.forward(this.here(this.current));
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

  private here({ function: start }: Place): Place {
    return { function: start, at: this.listing.cursor };
  }

  private show(place: Place): void {
    this.current = place;
    this.panel = "listing";
    void this.listing.show(place.at);
    void this.functions.show(place.function);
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
        if (this.current) void this.listing.refresh();
        break;
    }
    this.changed();
  }

  private changed(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}
