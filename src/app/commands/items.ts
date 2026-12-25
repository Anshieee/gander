import { codePlaceText, describeUse, entryText, type OpenImage, placeText, type Use } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import { Item, type Row } from "../output.ts";

/** Such as `0x4020 table`. */
export const namedItem = (at: Address, name: string) => new Item({ address: hex(at), name }, `${hex(at)} ${name}`);

/** Such as `call main+0x12`. */
export function useItem(opened: OpenImage, use: Use): Item {
  const described = describeUse(opened, use);
  const where = placeText(described);
  return new Item({ how: described.how, where, address: hex(use.from), entry: described.entry && { name: described.entry.name, function: hex(described.entry.function) } }, `${described.how} ${where}${described.entry ? ` (${entryText(opened, described.entry)})` : ""}`);
}

/** The same with a column for each part. */
export function useRow(opened: OpenImage, use: Use): Row {
  const { entry, how, ...place } = describeUse(opened, use);
  return { address: hex(use.from), how, where: placeText(place), entry: entry && new Item({ name: entry.name, function: hex(entry.function) }, entryText(opened, entry)), to: hex(use.to) };
}

/** The code that has a text in its instructions, as `compare main+0x12`. It has the same fields as `useItem`. */
export function codeUseItem(opened: OpenImage, at: Address, how: "compare" | "write"): Item {
  const where = codePlaceText(opened, at);
  return new Item({ how, where, address: hex(at), entry: null }, `${how} ${where}`);
}

/** Such as `main+0x12`, or `main+0x12 (address)` when the code there only takes the address of the next one. */
export function placeItem(opened: OpenImage, at: Address, isAddress = false): Item {
  const where = codePlaceText(opened, at);
  return new Item({ where, address: hex(at), isAddress }, `${where}${isAddress ? " (address)" : ""}`);
}

/** The same thing can be there many times, and one is enough. */
export const uniqueItems = (items: readonly Item[]): Item[] => [...new Map(items.map((item) => [String(item), item])).values()];
