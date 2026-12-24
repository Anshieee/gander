import { ENDS_OF_LISTING, type FunctionListing, type ListingLine, orderInListing, type Rows } from "../../engine/index.ts";
import { type Address, address } from "../../shared/index.ts";

/** How many rows to have on each side of the ones on screen, so that most scrolling needs no question. */
const MARGIN = 200;

/** What gives the order of the rows of a list. `rankOf`: a number that grows from row to row, for the lists whose keys do not. */
export interface Order<Row, Key, Page = unknown> { keyOf(row: Row): Key; first: Key; last: Key; rankOf?(key: Key, page: Page): bigint }

/** A list in this order stays in its place when the analysis adds rows above. */
export const BY_ADDRESS: Order<{ address: Address }, Address> = { keyOf: ({ address }) => address, first: address(0n), last: address(2n ** 64n - 1n) };
/** The parts of a function come after it, and most have a lower address. */
export const BY_LISTING: Order<ListingLine, Address, FunctionListing> = { ...BY_ADDRESS, first: address(ENDS_OF_LISTING.first), last: address(ENDS_OF_LISTING.last), rankOf: (at, { parts }) => orderInListing(parts, at) };
export const BY_LINE: Order<{ line: number }, number> = { keyOf: ({ line }) => line, first: 0, last: Infinity };

/** A long list of rows, of which only the part around the screen is loaded. It remembers the keys of rows and not their indexes. */
export class ScrollList<Row, Key extends Address | number, Page extends Rows<Row> = Rows<Row>> {
  page: Page | null = null;
  /** The selected row. */
  cursor: Key;
  private top: Key;
  private height = 1;
  private loads = 0;
  private loading = false;
  /** The key that `show` waits for. */
  private wanted: Key | null = null;

  constructor(
    private readonly order: Order<NoInfer<Row>, Key, NoInfer<Page>>, private readonly load: (around: Key, margin: number) => Promise<Page>, private readonly changed: () => void,
  ) {
    this.cursor = this.top = order.first;
  }

  /** The loaded rows that are on screen. */
  get visible(): readonly Row[] {
    return this.page?.rows.slice(this.topIndex, this.topIndex + this.height) ?? [];
  }

  /** The place of the screen in the whole list. */
  get firstVisible(): number {
    return this.page ? this.page.first + this.topIndex : 0;
  }

  get selected(): Row | null {
    return this.page?.rows[this.indexOf(this.cursor)] ?? null;
  }

  /** The rows of the last `show` did not arrive yet, so the cursor is still the old one. */
  get moving(): boolean {
    return this.wanted !== null;
  }

  resize(height: number): void {
    this.height = Math.max(1, height);
    this.reveal();
    this.changed();
  }

  /** Selects the row at a place, and loads it first when needed. */
  async show(at: Key): Promise<void> {
    this.wanted = at;
    if (!(await this.fetch(at))) return;
    this.wanted = null;
    this.cursor = this.keyAt(this.indexOf(at)) ?? at;
    this.reveal();
    this.changed();
  }

  /** Loads the same rows again, because the analysis found more. */
  async refresh(): Promise<void> {
    if (this.wanted !== null) return this.show(this.wanted);
    if (!(await this.fetch(this.top))) return;
    this.moveTop(this.indexOf(this.top)); // the row can be gone, or be too close to the end now
    this.changed();
    this.loadAhead();
  }

  /** Selects a row that is loaded. */
  select(at: Key): void {
    this.cursor = this.keyAt(this.indexOf(at)) ?? at;
    this.changed();
  }

  move(delta: number): void {
    const { page } = this;
    if (!page || page.rows.length === 0) return;
    // The screen scrolled so far away that the cursor is not loaded.
    const cursor = this.rankOf(this.cursor);
    if (cursor < this.rankOf(this.keyAt(0)!) || cursor > this.rankOf(this.keyAt(page.rows.length - 1)!)) return void this.show(this.cursor);
    this.cursor = this.keyAt(this.skipHeading(Math.min(page.rows.length - 1, Math.max(0, this.indexOf(this.cursor) + delta)), delta))!;
    this.reveal();
    this.changed();
    this.loadAhead();
  }

  movePages(delta: number): void {
    this.move(delta * Math.max(1, this.height - 1));
  }

  toStart(): Promise<void> {
    return this.show(this.order.first);
  }

  toEnd(): Promise<void> {
    return this.show(this.order.last);
  }

  /** Moves the screen and leaves the cursor where it is. */
  scroll(delta: number): void {
    this.moveTop(this.skipHeading(this.topIndex + delta, delta));
    this.changed();
    this.loadAhead();
  }

  /** false: a later load replaced this one. */
  private async fetch(around: Key): Promise<boolean> {
    const load = ++this.loads;
    this.loading = true;
    const page = await this.load(around, MARGIN + this.height);
    if (load !== this.loads) return false;
    this.loading = false;
    this.page = page;
    return true;
  }

  private loadAhead(): void {
    const { page } = this;
    if (!page || this.loading) return;
    const start = this.indexOf(this.top);
    const nearStart = start < MARGIN / 2 && page.first > 0;
    const nearEnd = page.rows.length - start - this.height < MARGIN / 2 && page.first + page.rows.length < page.total;
    if (nearStart || nearEnd) void this.refresh();
  }

  /** The first loaded row on the screen. A heading can be there only at the end of the list, so that no line is empty. */
  private get topIndex(): number {
    return Math.max(0, Math.min(this.indexOf(this.top), (this.page?.rows.length ?? 0) - this.height));
  }

  /** Scrolls only when the cursor is outside the screen. A cursor from far away goes to the first third. */
  private reveal(): void {
    const start = this.topIndex;
    const cursor = this.indexOf(this.cursor);
    const below = cursor - start - this.height;
    if (cursor === this.skipHeading(start - 1, -1)) this.moveTop(cursor);
    else if (below === 0 || (below === 1 && this.isHeading(cursor - 1))) this.moveTop(start + below + 1);
    else if (cursor < start || below > 0) this.moveTop(cursor - Math.floor(this.height / 3));
    else this.moveTop(start);
  }

  private moveTop(index: number): void {
    const rows = this.page?.rows ?? [];
    this.top = this.keyAt(Math.max(0, Math.min(index, rows.length - this.height))) ?? this.top;
  }

  /** A heading has the key of the row after it, which is the one that the key means. */
  private isHeading(index: number): boolean {
    const key = this.keyAt(index);
    return key !== null && key === this.keyAt(index + 1);
  }

  /** Going up, the row after a heading comes just after the one before it. */
  private skipHeading(index: number, delta: number): number {
    return delta < 0 && index > 0 && this.isHeading(index) ? index - 1 : index;
  }

  /** The key of a loaded row. */
  private keyAt(index: number): Key | null {
    const row = this.page?.rows[index];
    return row === undefined ? null : this.order.keyOf(row);
  }

  /** The loaded row that has the key, or the closest one before it. */
  private indexOf(at: Key): number {
    const value = this.rankOf(at);
    return Math.max(0, this.page?.rows.findLastIndex((row) => this.rankOf(this.order.keyOf(row)) <= value) ?? 0);
  }

  private rankOf(key: Key): Key | bigint {
    return this.page && this.order.rankOf ? this.order.rankOf(key, this.page) : key;
  }
}
