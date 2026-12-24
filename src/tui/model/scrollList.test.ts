import { expect, test } from "bun:test";
import { findRow, type FunctionListing, type ListingLine } from "../../engine/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { BY_ADDRESS, BY_LISTING, ScrollList } from "./scrollList.ts";

type Row = { address: Address };
const HEIGHT = 10;

/** A list with a row at each of the addresses, which a test can change. */
async function open(addresses: number[]) {
  const source = { rows: addresses.map((value) => ({ address: address(BigInt(value)) })), loads: 0 };
  const list = new ScrollList<Row, Address>(BY_ADDRESS, async (around: Address, margin) => {
    source.loads++;
    const first = Math.max(0, source.rows.findLastIndex((row) => row.address <= around) - margin);
    return { first, total: source.rows.length, rows: source.rows.slice(first, first + 2 * margin) };
  }, () => {});
  list.resize(HEIGHT);
  await list.show(address(0n));
  return { source, list, shown: () => list.visible.map((row) => Number(row.address)) };
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const settle = () => Bun.sleep(1);

test("moving past the edge scrolls one row, and the screen never passes the ends", async () => {
  const { list, shown } = await open(range(0, 1000));
  list.move(-1);
  expect(shown()).toEqual(range(0, HEIGHT));
  list.move(HEIGHT);
  expect(shown()).toEqual(range(1, HEIGHT + 1));
  await list.toEnd();
  expect(shown()).toEqual(range(990, 1000));
  expect(list.selected!.address).toBe(address(999n));
});

test("scrolling reaches every row, loading a few times and without moving the cursor", async () => {
  const { list, shown, source } = await open(range(0, 5000));
  for (let top = 0; top < 4990; top += 5) {
    expect(shown()).toEqual(range(top, top + HEIGHT));
    list.scroll(5);
    await settle();
  }
  expect(source.loads).toBeLessThan(60);
  expect(list.cursor).toBe(address(0n));
  // The cursor is not loaded any more. A key brings the screen back to it.
  list.move(1);
  await settle();
  expect(shown()).toContain(0);
});

test("the screen stays in its place when the analysis adds rows above", async () => {
  const { list, shown, source } = await open(range(0, 1000).map((i) => i * 2));
  await list.show(address(1000n));
  const before = shown();
  source.rows = range(0, 900).map((i) => ({ address: address(BigInt(i)) })).concat(source.rows.slice(450));
  await list.refresh();
  expect(shown()).toEqual(before);
});

test("new rows from the analysis do not cancel a move to another place", async () => {
  const { list, shown } = await open(range(0, 5000));
  void list.show(address(3000n));
  await list.refresh();
  expect(shown()).toContain(3000);
  expect(list.cursor).toBe(address(3000n));
});

test("the keys go through a listing whose part has lower addresses, and pass over its heading", async () => {
  const parts = [{ address: address(0n), size: 20 }];
  const row = (at: number, kind: "gap" | "part" = "gap") => ({ kind, address: address(BigInt(at)), goesTo: null }) as ListingLine;
  const rows = [...range(1000, 1020).map((at) => row(at)), row(0, "part"), ...range(0, 20).map((at) => row(at))];
  const list = new ScrollList<ListingLine, Address, FunctionListing>(BY_LISTING, async (around, margin) => {
    const first = Math.max(0, findRow(rows, parts, around) - margin);
    return { first, total: rows.length, rows: rows.slice(first, first + 2 * margin), parts } as Partial<FunctionListing> as FunctionListing;
  }, () => {});
  const shown = () => list.visible.map(({ kind, address }) => `${kind === "part" ? "part " : ""}${address}`);
  list.resize(4);
  await list.toStart();
  const down = rows.filter(({ kind }) => kind !== "part").map(({ address }) => address);
  for (const at of down) {
    expect([list.cursor, list.selected!.kind]).toEqual([at, "gap"]);
    expect(list.visible).toContain(list.selected!);
    if (at === 0n) expect(shown()).toEqual(["1018", "1019", "part 0", "0"]);
    list.move(1);
  }
  for (const at of down.toReversed()) {
    expect(list.cursor).toBe(at);
    expect(list.visible).toContain(list.selected!);
    list.move(-1);
  }
  await list.toEnd();
  expect(list.cursor).toBe(address(19n));
  for (let i = 0; i < rows.length; i++) list.scroll(-1);
  expect(shown()).toEqual(["1000", "1001", "1002", "1003"]);
});

test("the heading of a part can be the first row that is loaded", async () => {
  const parts = [{ address: address(0n), size: 600 }];
  const row = (at: number, kind: "gap" | "part" = "gap") => ({ kind, address: address(BigInt(at)), goesTo: null }) as ListingLine;
  const rows = [...range(1000, 1600).map((at) => row(at)), row(0, "part"), ...range(0, 600).map((at) => row(at))];
  let loaded: ListingLine[] = [];
  let before = 0;
  const list = new ScrollList<ListingLine, Address, FunctionListing>(BY_LISTING, async (around, margin) => {
    before = margin;
    const first = Math.max(0, findRow(rows, parts, around) - margin);
    loaded = rows.slice(first, first + 2 * margin);
    return { first, total: rows.length, rows: loaded, parts } as Partial<FunctionListing> as FunctionListing;
  }, () => {});
  list.resize(4);
  await list.show(address(0n));
  await list.show(address(BigInt(before - 1)));
  expect(loaded[0]!.kind).toBe("part");
  list.select(address(2n));
  list.move(-3);
  expect(list.cursor).toBe(address(0n));

  list.resize(601); // as many lines as the part has, with its heading
  await list.toEnd();
  expect(list.visible).toEqual(rows.slice(600));
});
