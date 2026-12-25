/** The names that somebody probably meant, or none. `func` can be `function`, and `strngs` is `strings`. */
export function suggest(text: string, names: readonly string[]): string[] {
  const near = names.map((name) => ({ name, away: name.startsWith(text) ? 0 : distance(text, name) }));
  return near.filter(({ name, away }) => away <= (Math.min(text.length, name.length) < 5 ? 1 : 2)).sort((a, b) => a.away - b.away).slice(0, 3).map(({ name }) => name);
}

/** How many letters to change, add or take away to get from one to the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, letter] of [...a].entries()) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) next.push(Math.min(next[j]! + 1, row[j + 1]! + 1, row[j]! + (letter === b[j] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}
