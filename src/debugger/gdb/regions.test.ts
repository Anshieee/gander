import { expect, test } from "bun:test";
import { address } from "../../shared/index.ts";
import type { Connection } from "./connection.ts";
import { ProcessRegions } from "./regions.ts";

test("a long list of regions comes in parts that end where a line does", async () => {
  const lines = Array.from({ length: 500 }, (_, i) => {
    const start = 0x7f0000000000 + i * 0x2000;
    return `${start.toString(16)}-${(start + 0x1000).toString(16)} r-${i % 2 ? "x" : "-"}p 00000000 08:01 263249 ${" ".repeat(10)}/lib/a library ${i}\n`;
  });
  const text = lines.join("");
  /** Gives whole lines, as Linux does. */
  const ask = async (question: string) => {
    if (question.startsWith("vFile:open:")) return "F5";
    const [, size, from] = question.split(",").map((part) => Number.parseInt(part.split(":").at(-1)!, 16)) as [number, number, number];
    const part = text.slice(from, from + size);
    const whole = part.slice(0, part.lastIndexOf("\n") + 1);
    return `F${whole.length.toString(16)};${whole}`;
  };
  const regions = (await new ProcessRegions({ ask } as Pick<Connection, "ask"> as Connection, 1).read())!;
  expect(regions).toHaveLength(500);
  expect(regions[499]).toEqual({ start: address(0x7f0000000000n + 499n * 0x2000n), end: address(0x7f0000000000n + 499n * 0x2000n + 0x1000n), isCode: true, name: "/lib/a library 499" });
  expect(regions.map(({ name }) => name)).toEqual(lines.map((_, i) => `/lib/a library ${i}`));
});
