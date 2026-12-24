import { join } from "node:path";
import type { Import, Module } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import { findCrash } from "../crash/findCrash.ts";
import type { FindFile } from "../crash/core/moduleFiles.ts";
import { readStacks } from "../crash/readStacks.ts";
import { createDataRow, placeOfRow } from "../data/dataRows.ts";
import { comment, rename } from "../edits/edit.ts";
import type { Edit, Editor } from "../edits/editFile.ts";
import { filterFunctions, type FunctionFilter, type Mark, markAt, markFunction } from "../edits/mark.ts";
import { DebugSession } from "../debugging/debugSession.ts";
import { LibraryStore } from "../debugging/libraryStore.ts";
import { EmulationSession } from "../emulation/emulationSession.ts";
import { createListing, type ListingRow } from "../listing/listing.ts";
import type { Reference } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import type { ImportLink, Location, ModuleLink } from "../project/linkScope.ts";
import { findRoutes } from "../routes/findRoutes.ts";
import type { MemoryView } from "../run/liveMemory.ts";
import type { FoundInRun, Resume, Run, RunView } from "../run/run.ts";
import { search, searchComments, type SearchResult } from "../search/search.ts";
import { typeText } from "../types/typeText.ts";
import { describeUse } from "../uses/describeUse.ts";
import { findUses, type Use } from "../uses/findUses.ts";
import { ValueLines } from "../values/valueLines.ts";
import { Links } from "./links.ts";
import { locate, type Place, type Target } from "./place.ts";
import type { DataLine, FunctionListing, FunctionRow, Rows, UseRow, ValuePage } from "./rows.ts";
import { crashViews, routeViews, type StackView } from "./stackViews.ts";

const MAX_HITS = 50;

/** Answers what the screen asks about an open image, with plain data. It never sends a whole list. */
export class Session {
  /** The last listing, because scrolling asks for parts of the same one. */
  private last: { function: Address; rows: readonly ListingRow[] } | null = null;

  /** The same for the last uses. */
  private lastUses: { key: string; uses: readonly Use[] } | null = null;

  /** The same for the functions that a filter leaves. */
  private lastFiltered: { filter: FunctionFilter; functions: readonly Address[] } | null = null;

  /** What runs now. It waits for what starts. */
  private run: Promise<Run | null> = Promise.resolve(null);
  private readonly links: Links;

  /** `path`: the one of the file, because a crash log knows it by its name. `cache`: the folder for what gander can get again. */
  constructor(private readonly opened: OpenImage, private readonly path: string, private readonly cache: string) {
    this.links = new Links(path);
  }

  /** The entry point of the program. A library can have none, and then it is the first function, or the first bytes. */
  start(): Place | null {
    const { image, functions } = this.opened;
    const at = image.entry ?? functions.addresses(0, 1)[0] ?? image.mappings[0]?.address;
    return at === undefined ? null : this.locate(at);
  }

  locate(at: Address): Place | null {
    return locate(this.opened, at);
  }

  /** `canChange`: the address is code, and the analysis can still find its function. */
  findPlace(at: Address): { place: Place | null; canChange: boolean } {
    const place = this.locate(at);
    const { functions, code } = this.opened;
    return { place, canChange: place?.kind === "data" && functions.result === null && code.positionOf(at) !== null };
  }

  functions(filter: FunctionFilter, around: Address, margin: number): Rows<FunctionRow> {
    const { functions, names, edits } = this.opened;
    const filtered = filter === "all" ? null : this.filtered(filter);
    const before = filtered ? filtered.findLastIndex((address) => address < around) + 1 : functions.countBefore(around);
    const first = Math.max(0, before - margin);
    const found = filtered ? filtered.slice(first, first + 2 * margin) : functions.addresses(first, 2 * margin);
    const rows = found.map((address): FunctionRow => ({
      address, mark: markAt(edits, address), name: names.ofFunction(address), kind: functions.importAt(address) ? "importStub" : functions.realStart(address) === address ? "code" : "stub",
    }));
    return { first, total: filtered?.length ?? functions.count, rows };
  }

  /** The rows of the function that starts at `start`. */
  listing(start: Address, around: Address, margin: number): FunctionListing {
    const { names, debugFunctions, signatures, edits } = this.opened;
    const rows = this.rowsOf(start);
    const middle = rows.findLastIndex(({ address }) => address <= around);
    const first = Math.max(0, middle - margin);
    const described = debugFunctions.get(start);
    return {
      name: names.ofFunction(start),
      signature: signatures.textAt(start),
      declared: described?.declared ?? null,
      mark: markAt(edits, start),
      first, total: rows.length,
      rows: rows.slice(first, first + 2 * margin).map((row) => ({ ...row, goesTo: row.kind === "instruction" ? this.targetOf(row.reference) : null })),
    };
  }

  /** The bytes of the mapping that has the address `inside`, with `width` of them in each row. */
  data(inside: Address, around: Address, margin: number, width: number): Rows<DataLine> {
    const mapping = this.opened.memory.mappingOf(inside)!;
    const { index, total } = placeOfRow(mapping, width, around);
    const first = Math.max(0, index - margin);
    const count = Math.min(total - first, 2 * margin);
    return {
      first, total,
      rows: Array.from({ length: count }, (_, i) => {
        const row = createDataRow(this.opened, mapping, width, first + i);
        return { ...row, pointers: row.pointers.map((pointer) => ({ ...pointer, goesTo: this.targetOf(pointer.reference) })) };
      }),
    };
  }

  /** The lines of the text of a variable around the line `around`, with `columns` letters in each one. */
  value(variable: Address, opened: readonly string[], around: number, margin: number, columns: number): ValuePage {
    const found = this.opened.variables.at(variable)!;
    const lines = new ValueLines(this.opened, found, opened, columns);
    const first = Math.max(0, Math.min(around, lines.total) - margin);
    return {
      name: found.name,
      declaration: typeText(this.opened.debug.types, found.type, found.name ?? ""),
      first, total: lines.total,
      rows: lines.between(first, first + 2 * margin).map((line) => ({
        ...line, text: line.text.map(({ kind, text, to }) => ({ kind, text, goesTo: to === null ? null : this.locate(to) })),
      })),
    };
  }

  /** What uses the thing in a place. */
  uses(place: Place, around: Address, margin: number): Rows<UseRow> {
    const uses = this.usesOf(place);
    const first = Math.max(0, uses.findLastIndex(({ from }) => from <= around) - margin);
    return {
      first, total: uses.length,
      rows: uses.slice(first, first + 2 * margin).map((use) => ({ ...describeUse(this.opened, use), address: use.from, goesTo: this.locate(use.from)! })),
    };
  }

  search(text: string): SearchResult {
    return search(this.opened, text, MAX_HITS);
  }

  searchComments(text: string): SearchResult {
    return searchComments(this.opened, text, MAX_HITS);
  }

  rename(at: Address, name: string): Edit | { problem: string } {
    return this.edited(rename(this.opened, at, name, { by: "user", reason: null }));
  }

  comment(at: Address, text: string): Edit | { problem: string } {
    return this.edited(comment(this.opened, at, text, { by: "user", reason: null }));
  }

  /** Marks a function, or takes its mark away with null. */
  mark(start: Address, mark: Mark | null, why: string | null): Edit | { problem: string } {
    return this.edited(markFunction(this.opened, start, mark, { by: "user", reason: why }));
  }

  /** What an import is in the libraries of a program. `places`: the files and folders where they can be. */
  async link(imported: Import, program: string, places: readonly string[]): Promise<ImportLink | { problem: string }> {
    const scope = await this.links.scope(program, places);
    return "problem" in scope ? scope : scope.link(imported);
  }

  /** The file of a library that a crash log names. */
  async findModule(module: Module, program: string, places: readonly string[]): Promise<ModuleLink | { problem: string }> {
    const scope = await this.links.scope(program, places);
    return "problem" in scope ? scope : scope.findModule(module);
  }

  /** The stacks of a crash log or a core dump of a program. `places`: the files and folders where its libraries can be. */
  async crash(logPath: string, program: string, places: readonly string[]): Promise<readonly StackView[] | { problem: string }> {
    const read = await readStacks(logPath, program, places).catch((error: Error) => ({ problem: error.message })); // the user can write any path
    if ("problem" in read) return read;
    const stacks = findCrash(this.opened, this.path, read);
    return "problem" in stacks ? stacks : crashViews(this.opened, stacks);
  }

  /** The calls that can bring data from outside to a function. */
  routes(target: Address): readonly StackView[] {
    return routeViews(this.opened, target, findRoutes(this.opened, target, null));
  }

  /** Undoes the last edit of the user or of the agents. null: there is none. */
  undo(by: Editor): Edit | null {
    return this.edited(this.opened.edits.undo(by));
  }

  redo(by: Editor): Edit | null {
    return this.edited(this.opened.edits.redo(by));
  }

  /** Gets a function ready to run in the emulator. */
  emulate(start: Address, text: string, breakpoints: readonly Location[]): Promise<RunView | { problem: string }> {
    return this.startRun(() => EmulationSession.start(this.opened, this.path, start, text, breakpoints));
  }

  /** Starts the program, or takes control of a process of it. `how`: `host:port`, or a command that talks with gdbserver. `places`: where its libraries can be. */
  debug(how: string, breakpoints: readonly Location[], places: readonly string[]): Promise<RunView | { problem: string }> {
    return this.startRun(() => DebugSession.start(this.opened, this.path, how, breakpoints, this.fileFinder(places), new LibraryStore(join(this.cache, "libraries"))));
  }

  async resume(how: Resume): Promise<RunView | { problem: string } | null> {
    return (await this.run)!.resume(how);
  }

  /** Describes what runs again, after the user said where more libraries are. */
  async look(places: readonly string[]): Promise<RunView | null> {
    return (await this.run)?.look(this.fileFinder(places)) ?? null;
  }

  /** Gets the file of a library from the computer of the process that runs. null: it cannot. */
  async getLibrary(name: string): Promise<string | null> {
    return (await this.run)?.getLibrary(name) ?? null;
  }

  /** Finds an address of what runs: the one of a place of a file, or of text such as "rsp+0x20". */
  async findInRun(what: Location | string): Promise<FoundInRun> {
    return (await this.run)?.find(what) ?? { problem: "Nothing runs" };
  }

  /** The memory of what runs. null: it is not there. */
  async memory(inside: Address, around: Address, margin: number, width: number): Promise<MemoryView | null> {
    return (await this.run)?.memory(inside, around, margin, width) ?? null;
  }

  async selectThread(id: string): Promise<RunView | { problem: string } | null> {
    return (await this.run)!.selectThread(id);
  }

  /** Stops the code that runs. The answer to `resume` says where. */
  async interrupt(): Promise<void> {
    (await this.run)?.interrupt();
  }

  /** false: what runs does not have the file yet. */
  async setBreakpoint(at: Location, isOn: boolean): Promise<boolean> {
    return (await this.run)?.setBreakpoint(at, isOn) ?? true;
  }

  async stopRun(): Promise<void> {
    await (await this.run)?.stop();
    this.run = Promise.resolve(null);
  }

  /** The analysis went on, or there was an edit, so what this remembers can be old. */
  refresh(): void {
    this.last = null;
    this.lastUses = null;
    this.lastFiltered = null;
  }

  private fileFinder(places: readonly string[]): FindFile {
    return async (module) => {
      const link = await this.findModule(module, this.path, places);
      return "kind" in link && link.kind === "found" ? link.path : null;
    };
  }

  private async startRun(start: () => Promise<{ run: Run; view: RunView } | { problem: string }>): Promise<RunView | { problem: string }> {
    await this.stopRun();
    const starting = start();
    this.run = starting.then((started) => ("problem" in started ? null : started.run));
    const started = await starting;
    return "problem" in started ? started : started.view;
  }

  private edited<T>(result: T): T {
    this.refresh();
    return result;
  }

  private usesOf(place: Place): readonly Use[] {
    // Not the row that is selected, because the uses are of the whole thing.
    const key = place.kind === "code" ? `code ${place.function}` : place.kind === "value" ? `value ${place.variable}` : `data ${place.at} ${place.size}`;
    if (this.lastUses?.key !== key) this.lastUses = { key, uses: findUses(this.opened, place) };
    return this.lastUses.uses;
  }

  private filtered(filter: Exclude<FunctionFilter, "all">): readonly Address[] {
    if (this.lastFiltered?.filter !== filter) this.lastFiltered = { filter, functions: filterFunctions(this.opened, filter) };
    return this.lastFiltered.functions;
  }

  private rowsOf(start: Address): readonly ListingRow[] {
    if (this.last?.function !== start) this.last = { function: start, rows: createListing(this.opened, this.opened.functions.at(start)!) };
    return this.last.rows;
  }

  private targetOf(reference: Reference | null): Target | null {
    if (reference?.kind === "import") return reference;
    return reference && "address" in reference ? this.locate(reference.address) : null;
  }
}
