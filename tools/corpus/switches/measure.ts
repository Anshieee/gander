import { openDecoder } from "../../../src/decoder/index.ts";
import { analyzeImage } from "../../../src/engine/index.ts";
import { loadImage, readDebugInfo } from "../../../src/loaders/index.ts";
import type { Address } from "../../../src/shared/index.ts";

export interface Measure {
  /** The tables that the compiler wrote. */
  real: number;
  /** The ones where gander has the same targets in the same order. */
  exact: number;
  /** What is different in the others, one line for each. */
  problems: string[];
  /** Tables of the program itself, such as an array of labels for `goto *next[i]`. The compiler does not say how long they are. */
  others: number;
}

/** Compares the switches that gander finds with the tables in `path`.tables, which compile.sh writes. */
export async function measureSwitches(path: string): Promise<Measure> {
  const bytes = await Bun.file(path).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind === "unsupported") throw new Error(loaded.reason);
  const { image } = loaded;
  const labels = new Map(image.symbols.map(({ name, address }) => [name, address]));
  const addressOf = (label: string) => {
    const at = labels.get(label);
    if (at === undefined) throw new Error(`${path} has no label ${label}`);
    return at;
  };
  const lines = (await Bun.file(`${path}.tables`).text()).split("\n").filter((line) => line !== "");
  const real = new Map(lines.map((line) => {
    const [table, ...targets] = line.trim().split(" ").map(addressOf);
    return [table!, targets] as const;
  }));

  // A normal program does not have the labels.
  const { functions } = analyzeImage(await openDecoder(), { ...image, symbols: image.symbols.filter(({ name }) => !name.startsWith("L.")) }, await readDebugInfo(image, bytes), bytes);
  const found = new Map([...functions].flatMap((entry) => (entry.kind === "code" ? entry.switches : [])).map(({ table, targets }) => [table, targets]));
  const problems = [...real].flatMap(([table, targets]) => {
    const got = found.get(table);
    if (!got) return [`0x${table.toString(16)}: not found`];
    return Bun.deepEquals(got, targets) ? [] : [`0x${table.toString(16)}: it has ${text(targets)}, and gander says ${text(got)}`];
  });
  return { real: real.size, exact: real.size - problems.length, problems, others: [...found.keys()].filter((table) => table === null || !real.has(table)).length };
}

const text = (targets: readonly Address[]) => targets.map((at) => at.toString(16)).join(" ");
