// PROTOTYPE. Memory used by one analysis, in a process that does nothing else.
import { heapStats } from "bun:jsc";
import { Engine, solveFromScratch } from "./engine.ts";
import { loadProgram } from "./macho.ts";

const [path, mode] = process.argv.slice(2);
const program = await loadProgram(path!);
const used = () => { Bun.gc(true); const { heapSize, extraMemorySize } = heapStats(); return (heapSize + extraMemorySize) / 1e6; };
const before = used();
let keep: unknown;
if (mode === "scratch") keep = solveFromScratch(program);
else {
  const engine = new Engine(program);
  for (const _ of engine.discover("doubling"));
  engine.solveAll();
  keep = engine;
}
console.log(`${mode}: ${(used() - before).toFixed(0)} MB kept, process ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`, keep ? "" : "?");
