import type { Import, Module } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import { findCrash } from "../crash/findCrash.ts";
import { readStacks } from "../crash/readStacks.ts";
import type { CorrectionKind } from "../corrections/corrections.ts";
import { correctTargets, readTargetsText, toggleReturns, toggleStart } from "../corrections/correct.ts";
import { createDataRow, placeOfRow } from "../data/dataRows.ts";
import { declare, include, undeclare } from "../declarations/declare.ts";
import { setField } from "../declarations/field.ts";
import type { DiscoveredFunction } from "../discovery/function.ts";
import { comment, rename } from "../edits/edit.ts";
import type { Edit, Editor } from "../edits/editFile.ts";
import { filterFunctions, type FunctionFilter, type Mark, markAt, markFunction } from "../edits/mark.ts";
import { describeValues } from "../inference/describeValues.ts";
import { createListing, type ListingRow } from "../listing/listing.ts";
import type { Reference } from "../listing/reference.ts";
import { findRow } from "../listing/rowOrder.ts";
import type { OpenImage } from "../openImage.ts";
import type { ImportLink, ModuleLink } from "../project/linkScope.ts";
import { findRoutes } from "../routes/findRoutes.ts";
import { search, searchComments, type SearchResult } from "../search/search.ts";
import { describeUse, entryText } from "../uses/describeUse.ts";
import { findUses, type Use } from "../uses/findUses.ts";
import { describeIncoming } from "../spread/describeIncoming.ts";
import { FileValues } from "../values/fileValues.ts";
import type { Links } from "./links.ts";
import { locate, type Place, type Target } from "./place.ts";
import type { Correction, DataLine, FramePage, FunctionListing, FunctionRow, Rows, UseRow, ValuePage } from "./rows.ts";
import { type ValueQuestion, valuePage } from "./valuePage.ts";
import { crashViews, routeViews, type StackView, useFrames } from "./stackViews.ts";

const MAX_HITS = 50;

/** Answers what the screen asks about an open image, with plain data. It never sends a whole list. */
export class Session {
  /** The last listing, because scrolling asks for parts of the same one. */
  private last: { asked: Address; entry: DiscoveredFunction; rows: readonly ListingRow[] } | null = null;

  /** The same for the last uses. */
  private lastUses: { key: string; uses: readonly Use[] } | null = null;

  /** The same for the functions that a filter leaves. */
  private lastFiltered: { filter: FunctionFilter; functions: readonly Address[] } | null = null;

  /** `path`: the one of the file, because a crash log knows it by its name. */
  constructor(private opened: OpenImage, private readonly path: string, private readonly links: Links) {}

  /** Answers with another analysis of the same file from now on. */
  use(opened: OpenImage): void {
    this.opened = opened;
    this.refresh();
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
    const { functions, names } = this.opened;
    const filtered = filter === "all" ? null : this.filtered(filter);
    const before = filtered ? filtered.findLastIndex((address) => address < around) + 1 : functions.countBefore(around);
    const first = Math.max(0, before - margin);
    const found = filtered ? filtered.slice(first, first + 2 * margin) : functions.addresses(first, 2 * margin);
    const rows = found.map((address): FunctionRow => ({
      address, mark: markAt(this.opened, address), name: names.ofFunction(address), kind: functions.importAt(address) ? "importStub" : functions.realStart(address) === address ? "code" : "stub",
    }));
    return { first, total: filtered?.length ?? functions.count, rows };
  }

  /** The rows of a function. What starts at `asked` can have become a part of another one when the analysis ended. */
  listing(asked: Address, around: bigint, margin: number): FunctionListing {
    const { functions, names, debugFunctions, signatures, edits } = this.opened;
    const { entry, rows } = this.listingOf(asked);
    const start = entry.address;
    const parts = entry.kind === "code" ? entry.parts : [];
    const middle = findRow(rows, parts, around);
    const first = Math.max(0, middle - margin);
    const described = debugFunctions.get(start);
    const correctedAt = (at: Address, only?: CorrectionKind) => edits.corrected.filter(({ address, kind }) => address === at && (!only || kind === only)) as Correction[];
    return {
      function: start, parts,
      name: names.ofFunction(start),
      signature: signatures.textAt(start),
      prototype: edits.prototypes.get(start)?.value ?? null,
      fromOthers: describeIncoming(this.opened, start),
      neverReturns: functions.neverReturns({ kind: "function", address: start }),
      declared: described?.declared ?? null,
      mark: markAt(this.opened, start),
      corrected: correctedAt(start).filter(({ kind }) => kind !== "targets"),
      first, total: rows.length,
      rows: rows.slice(first, first + 2 * margin).map((row) => ({ ...row, corrected: row.address === start ? correctedAt(row.address, "targets") : correctedAt(row.address), goesTo: row.kind === "instruction" ? this.targetOf(row.reference) : null, numberGoesTo: row.kind === "instruction" ? this.targetOf(row.number) : null })),
    };
  }

  /** The places of the stack that a function uses. */
  frame(start: Address): FramePage {
    const entry = this.functionAt(start);
    const frame = entry.kind === "code" ? describeValues(this.opened, entry).frame : [];
    return { first: 0, total: frame?.length ?? 0, rows: frame?.map((place, line) => ({ ...place, line })) ?? [], isTooLarge: frame === null };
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

  /** The value that a variable has when the system loads the file. */
  value(question: ValueQuestion): ValuePage {
    return { ...valuePage(this.opened, new FileValues(this.opened), question), isLive: false };
  }

  /** What uses the thing in a place. */
  uses(place: Place, around: Address, margin: number): Rows<UseRow> {
    const uses = this.usesOf(place);
    const first = Math.max(0, uses.findLastIndex(({ from }) => from <= around) - margin);
    return {
      first, total: uses.length,
      rows: uses.slice(first, first + 2 * margin).map((use) => {
        const described = describeUse(this.opened, use);
        return { ...described, address: use.from, goesTo: this.locate(use.from)!, entryText: described.entry && entryText(this.opened, described.entry) };
      }),
    };
  }

  /** What uses the thing at an address, as `useView` has it. */
  useFrames(at: Address): StackView["frames"] {
    return useFrames(this.opened, this.usesOf(this.locate(at)!));
  }

  /** The name of the thing in a place. null: it has none. */
  nameOf(place: Place): string | null {
    const { names, variables } = this.opened;
    return place.kind === "code" ? names.ofFunction(place.function) : place.kind === "value" ? variables.at(place.variable)!.name : null;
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

  /** Says in C what a function takes and returns, and what types have inside. Without text, it takes the declaration of the function away. */
  async declare(start: Address, text: string): Promise<readonly Edit[] | { problem: string }> {
    const author = { by: "user", reason: null } as const;
    return this.edited(await (text === "" ? undeclare(this.opened, start, author) : declare(this.opened, text, start, author)));
  }

  /** Such as `openssl/ssl.h -I /home/me/include -D WIDTH=8`. */
  async include(text: string): Promise<readonly Edit[] | { problem: string }> {
    const [header, ...options] = text.split(/\s+(?=-[ID])/);
    const valuesOf = (option: string) => options.filter((each) => each.startsWith(option)).map((each) => each.slice(2).trim());
    return this.edited(await include(this.opened, header!, { folders: valuesOf("-I"), macros: valuesOf("-D") }, { by: "user", reason: null }));
  }

  /** A new name for a member of a declared record, or a new member such as `long used`. */
  async field(record: string, offset: number, text: string): Promise<readonly Edit[] | { problem: string }> {
    return this.edited(await setField(this.opened, record, offset, text, { by: "user", reason: null }));
  }

  /** Says the opposite of what gander thinks about how a function or a call ends, or takes away what somebody said. */
  toggleReturns(at: Address): Edit | { problem: string } {
    return this.edited(toggleReturns(this.opened, at, { by: "user", reason: null }));
  }

  toggleStart(at: Address): Edit | { problem: string } {
    return this.edited(toggleStart(this.opened, at, { by: "user", reason: null }));
  }

  /** Where a jump can go, such as `0x401b20 0x401b48` or `table:0x4a2000:60`. Without text, it takes away what somebody said. */
  targets(jump: Address, text: string): Edit | { problem: string } {
    const targets = text === "" ? null : readTargetsText(this.opened, text.split(/[\s,]+/));
    return targets && "problem" in targets ? targets : this.edited(correctTargets(this.opened, jump, targets, { by: "user", reason: null }));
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

  /** The stacks of a crash log of a program. `places`: the files and folders where its libraries can be. */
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
  undo(by: Editor): Edit | { problem: string } | null {
    return this.edited(this.opened.edits.undo(by));
  }

  redo(by: Editor): Edit | { problem: string } | null {
    return this.edited(this.opened.edits.redo(by));
  }

  /** The analysis went on, or there was an edit, so what this remembers can be old. */
  refresh(): void {
    this.last = null;
    this.lastUses = null;
    this.lastFiltered = null;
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

  private listingOf(asked: Address) {
    if (this.last?.asked === asked) return this.last;
    const entry = this.functionAt(asked);
    return (this.last = { asked, entry, rows: createListing(this.opened, entry) });
  }

  /** A correction can take a function away while the screen still asks for it. It has no code then. */
  private functionAt(asked: Address): DiscoveredFunction {
    return this.opened.functions.at(asked) ?? { kind: "code", address: asked, ranges: [], parts: [], otherEntries: [], guarded: [], calls: [], switches: [], computedJumps: [], invalid: [] };
  }

  private targetOf(reference: Reference | null): Target | null {
    if (reference?.kind === "import") return reference;
    return reference && "address" in reference ? this.locate(reference.address) : null;
  }
}
