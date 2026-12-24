// PROTOTYPE. bun spikes/evaluator/run.ts <thin ARM64 Mach-O file>

import { CHARS, FILE, INT, PTR, type Signature } from "./analysis.ts";
import { Engine, differences, solveFromScratch } from "./engine.ts";
import { loadProgram } from "./macho.ts";

const path = process.argv[2];
if (!path) throw new Error("usage: bun spikes/evaluator/run.ts <thin ARM64 Mach-O file>");

let seed = 12345;
const random = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
const timed = <T>(run: () => T): [T, number] => { const t = performance.now(); const value = run(); return [value, performance.now() - t]; };
const ms = (n: number) => `${n.toFixed(n < 10 ? 2 : 0)} ms`;
const spread = (list: number[]) => { const s = list.toSorted((a, b) => a - b); return `median ${ms(s[s.length >> 1]!)}, 95% ${ms(s[Math.floor(s.length * 0.95)]!)}, max ${ms(s.at(-1)!)}`; };

const program = await loadProgram(path);
console.log(`${path}: ${(program.code.byteLength / 1e6).toFixed(1)} MB of code, ${program.starts.length} functions, ${program.imports.size} imports`);

solveFromScratch(program); // warm up the JIT, so both sides are measured warm
const [expected, scratchMs] = timed(() => solveFromScratch(program));
console.log(`\nno evaluator, whole file: ${ms(scratchMs)}`);

{
  const engine = new Engine(program);
  const [, openMs] = timed(() => engine.types(program.entry));
  console.log(`evaluator, open the entry point before discovery: ${ms(openMs)}, functions decoded: ${engine.flow.runs}`);
}

for (const batch of [256, 2048, "doubling", Infinity] as const) {
  const engine = new Engine(program);
  const before = engine.groupTypes;
  let batches = 0;
  const visible: number[] = [];
  const start = performance.now();
  for (const _ of engine.discover(batch)) { batches++; visible.push(timed(() => engine.types(program.entry))[1]); }
  const discovered = performance.now() - start;
  const depth = engine.evaluator.maxDepth;
  engine.solveAll();
  const total = performance.now() - start;
  console.log(`batch ${batch}: ${batches} batches, discovery with entry point on screen ${ms(discovered)} (grouping ${ms(engine.groupingMs)}), everything ${ms(total)}, ` +
    `group solves ${before.runs} for ${engine.groups.length} groups, deepest request chain ${depth}, wrong ${differences(engine, expected)}`);
  console.log(`  refresh of the visible function after a batch: ${spread(visible)}`);
}

const engine = new Engine(program);
for (const _ of engine.discover(Infinity)); // no screen
engine.solveAll();
console.log("");
console.log(`groups: ${engine.groups.length}, largest: ${engine.groups.reduce((m, g) => Math.max(m, g.length), 0)} functions`);

const options: Signature[] = [[CHARS, INT, 0, 0, 0, 0, 0, 0, PTR], [FILE, CHARS, 0, 0, 0, 0, 0, 0, INT], [0, 0, 0, 0, 0, 0, 0, 0, CHARS]];
const user = new Map<number, Signature>();
const screen: number[] = [], everything: number[] = [], solves: number[] = [];
for (let i = 0; i < 300; i++) {
  const fn = program.starts[random(program.starts.length)]!;
  const value = options[random(options.length)]!;
  user.set(fn, value);
  engine.setSignature(fn, value);
  const runs = engine.groupTypes.runs;
  const [, a] = timed(() => engine.types(program.entry));
  const [, b] = timed(() => engine.solveAll());
  screen.push(a); everything.push(a + b); solves.push(engine.groupTypes.runs - runs);
}
solves.sort((a, b) => a - b);
console.log(`\n300 signature edits`);
console.log(`  entry point up to date again: ${spread(screen)}`);
console.log(`  whole file up to date again:  ${spread(everything)}`);
console.log(`  groups solved again per edit: median ${solves[150]}, 95% ${solves[285]}, max ${solves[299]}`);
console.log(`  functions that differ from a run from scratch: ${differences(engine, solveFromScratch(program, user))}`);
for (const fn of user.keys()) engine.setSignature(fn, null);
console.log(`  after undoing all edits: ${differences(engine, expected)}`);

{
  const hints = program.starts.slice();
  for (let i = hints.length - 1; i > 0; i--) { const j = random(i + 1); [hints[i], hints[j]] = [hints[j]!, hints[i]!]; }
  const shuffled = new Engine(program);
  for (const _ of shuffled.discover(2048, hints)) shuffled.types(program.entry);
  console.log(`\nshuffled discovery, functions that differ: ${differences(shuffled, expected)}`);
}
{
  const broken = new Engine(program);
  broken.evaluator.forget = broken.signature;
  for (const _ of broken.discover(2048)) broken.solveAll();
  console.log(`dependency on signatures not recorded (a bug on purpose), functions that differ: ${differences(broken, expected)}`);
}
