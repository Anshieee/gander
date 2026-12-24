/**
 * Fuzzy matching with the scores of fzf ("v2" in junegunn/fzf src/algo/algo.go), adapted from honk.
 * Every character of the query must appear in the target, in order. A match scores higher when its
 * characters start words and are next to each other:
 *
 *   "pc" in "parse_chunk"  -> both start a word:   high score
 *   "pc" in "epoch"        -> inside a word:       lower score
 */
export interface FuzzyMatch {
  score: number;
  /** The places in the target of the characters that matched, in order. */
  positions: number[];
}

const MATCH = 16;
const GAP_START = -3;
const GAP_EXTENSION = -1;
/** The first letter of a word, such as the "c" in `parse_chunk` or in `std::cout`. */
const WORD_START = 8;
/** The "C" in `parseChunk` and the "2" in `utf2`. */
const CAMEL = 7;
const CONSECUTIVE = 4;
const FIRST_CHARACTER_FACTOR = 2;

const isUpper = (c: number) => c >= 0x41 && c <= 0x5a;
const isDigit = (c: number) => c >= 0x30 && c <= 0x39;
/** Letters outside ASCII are letters without case. */
const isWord = (c: number) => (c >= 0x61 && c <= 0x7a) || isUpper(c) || isDigit(c) || c >= 0x80;
const fold = (c: number) => (isUpper(c) ? c + 0x20 : c);

function bonusOf(before: number, c: number): number {
  if (!isWord(c) || !isWord(before)) return WORD_START;
  return (isUpper(c) && !isUpper(before)) || (isDigit(c) && !isDigit(before)) ? CAMEL : 0;
}

/** The score of a place without a match. It stays below any real score when bonuses are added to it. */
const NONE = -(2 ** 30);

// Used again by each match, because one search can have 100,000 of them.
let scores = new Int32Array();
let runs = new Int32Array();
let from = new Int32Array();

/** null: the target does not have the characters of the query in order. The case of ASCII letters does not matter. */
export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  // Most targets fail here, before anything is allocated.
  let first = -1;
  let found = 0;
  for (let j = 0; j < target.length && found < query.length; j++) {
    if (fold(target.charCodeAt(j)) !== fold(query.charCodeAt(found))) continue;
    if (found++ === 0) first = j;
  }
  if (found < query.length) return null;
  if (found === 0) return { score: 0, positions: [] };

  // For each character of the query and each place of the target: the best score with a match there, the
  // bonus that a run of matches passes on, and the place of the character before it on the best path.
  const width = target.length;
  const cells = query.length * width;
  if (cells > scores.length) {
    scores = new Int32Array(cells);
    runs = new Int32Array(cells);
    from = new Int32Array(cells);
  }
  scores.fill(NONE, 0, cells);
  for (let i = 0; i < query.length; i++) {
    const row = i * width;
    const above = row - width;
    const wanted = fold(query.charCodeAt(i));
    let gapScore = NONE;
    let gapFrom = -1;
    for (let j = first + i; j < width; j++) {
      if (i > 0 && j >= 2) {
        const opened = scores[above + j - 2]! + GAP_START;
        gapScore += GAP_EXTENSION;
        if (opened >= gapScore) {
          gapScore = opened;
          gapFrom = j - 2;
        }
      }
      const c = target.charCodeAt(j);
      if (fold(c) !== wanted) continue;
      const bonus = j === 0 ? WORD_START : bonusOf(target.charCodeAt(j - 1), c);
      if (i === 0) {
        scores[row + j] = MATCH + bonus * FIRST_CHARACTER_FACTOR;
        runs[row + j] = bonus;
        continue;
      }
      // A run keeps the bonus of its first character, unless this one starts a word.
      const run = Math.max(bonus, runs[above + j - 1]!);
      const next = scores[above + j - 1]! + MATCH + Math.max(run, CONSECUTIVE);
      const afterGap = gapScore + MATCH + bonus;
      const continues = next >= afterGap;
      scores[row + j] = continues ? next : afterGap;
      runs[row + j] = continues ? run : bonus;
      from[row + j] = continues ? j - 1 : gapFrom;
    }
  }

  const last = (query.length - 1) * width;
  let end = first;
  for (let j = first; j < width; j++) if (scores[last + j]! > scores[last + end]!) end = j;
  const positions: number[] = [];
  for (let i = query.length - 1, j = end; i >= 0; j = from[i * width + j]!, i--) positions.push(j);
  return { score: scores[last + end]!, positions: positions.reverse() };
}
