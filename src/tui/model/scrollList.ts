import type { Rows } from "../../engine/index.ts";
import { type Address, address } from "../../shared/index.ts";

/** How many rows to have on each side of the ones on screen, so that most scrolling needs no question. */
const MARGIN = 200;
const LAST = address(2n ** 64n - 1n);

/**
 * A long list of rows with addresses, of which only the part around the screen is loaded. It
 * remembers addresses and not indexes, so it stays in its place when the analysis adds rows above.
 */
export class ScrollList<Row extends { address: Address }, Page extends Rows<Row> = Rows<Row>> {
  page: Page | null = null;
  /** The selected row. */
  cursor: Address = address(0n);
  private top: Address = address(0n);
  private height = 1;
  private loads = 0;
  private loading = false;
  /** The address that `show` waits for. */
  private wanted: Address | null = null;

  constructor(private readonly load: (around: Address, margin: number) => Promise<Page>, private readonly changed: () => void) {}

  /** The loaded rows that are on screen. */
  get visible(): readonly Row[] {
    const start = this.indexOf(this.top);
    return this.page?.rows.slice(start, start + this.height) ?? [];
  }

  /** The place of the screen in the whole list. */
  get firstVisible(): number {
    return this.page ? this.page.first + this.indexOf(this.top) : 0;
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

  /** Selects the row at an address, and loads it first when needed. */
  async show(at: Address): Promise<void> {
    this.wanted = at;
    if (!(await this.fetch(at))) return;
    this.wanted = null;
    this.cursor = this.page!.rows[this.indexOf(at)]?.address ?? at;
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
  select(at: Address): void {
    this.cursor = this.page?.rows[this.indexOf(at)]?.address ?? at;
    this.changed();
  }

  move(delta: number): void {
    const { page } = this;
    if (!page || page.rows.length === 0) return;
    // The screen scrolled so far away that the cursor is not loaded.
    if (this.cursor < page.rows[0]!.address || this.cursor > page.rows.at(-1)!.address) return void this.show(this.cursor);
    const index = Math.min(page.rows.length - 1, Math.max(0, this.indexOf(this.cursor) + delta));
    this.cursor = page.rows[index]!.address;
    this.reveal();
    this.changed();
    this.loadAhead();
  }

  movePages(delta: number): void {
    this.move(delta * Math.max(1, this.height - 1));
  }

  toStart(): Promise<void> {
    return this.show(address(0n));
  }

  toEnd(): Promise<void> {
    return this.show(LAST);
  }

  /** Moves the screen and leaves the cursor where it is. */
  scroll(delta: number): void {
    this.moveTop(this.indexOf(this.top) + delta);
    this.changed();
    this.loadAhead();
  }

  /** false: a later load replaced this one. */
  private async fetch(around: Address): Promise<boolean> {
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

  /** Scrolls only when the cursor is outside the screen. A cursor from far away goes to the first third. */
  private reveal(): void {
    const start = this.indexOf(this.top);
    const cursor = this.indexOf(this.cursor);
    if (cursor === start - 1) this.moveTop(cursor);
    else if (cursor === start + this.height) this.moveTop(start + 1);
    else if (cursor < start || cursor > start + this.height) this.moveTop(cursor - Math.floor(this.height / 3));
    else this.moveTop(start);
  }

  private moveTop(index: number): void {
    const rows = this.page?.rows ?? [];
    const row = rows[Math.max(0, Math.min(index, rows.length - this.height))];
    if (row) this.top = row.address;
  }

  /** The loaded row that has the address, or the closest one before it. */
  private indexOf(at: Address): number {
    return Math.max(0, this.page?.rows.findLastIndex((row) => row.address <= at) ?? 0);
  }
}
