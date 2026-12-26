import { expect, test } from "bun:test";
import type { Names } from "./names.ts";
import { nearNames } from "./nearNames.ts";

const near = (text: string, ...names: string[]) => nearNames({ all: () => names.map((name) => [name, []] as const).values() } as unknown as Names, text);

test("a name whose last part is the text comes before a shorter one with its letters", () => {
  expect(near("main", "main.add", "runtime.main", "main.main", "domain")).toBe("Names with these letters: main.main, runtime.main, domain, main.add");
  expect(near("area", "areas", "my_area", "shapes::Square::area", "area_of")).toBe("Names with these letters: shapes::Square::area, areas, area_of, my_area");
  expect(near("add", "os.Add", "added", "main.(*list).add")).toBe("Names with these letters: main.(*list).add, added, os.Add");
});

test("a place finds the names of its start, and many names are cut", () => {
  expect(near("main+0x12", "main.main")).toBe("Names with these letters: main.main");
  expect(near("abc", ...[1, 2, 3, 4, 5, 6, 7].map((number) => `abc${number}`))).toBe("Names with these letters: abc1, abc2, abc3, abc4, abc5, and 2 more that the command search shows");
});
