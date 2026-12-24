import { type FileOffset, fileOffset } from "../../shared/index.ts";

/**
 * "decoded": gander read it. "recognized": gander knows what it is, and did not read it.
 * "padding": no section or table describes it, and it is all zeros. "unknown": nothing describes it.
 */
export type CoverageKind = "decoded" | "recognized" | "padding" | "unknown";

export interface CoverageRange { offset: FileOffset; size: bigint; kind: CoverageKind; what: string }

/** Ranges in order, without gaps, for the whole file. */
export type Coverage = readonly CoverageRange[];

/** What a loader knows about a range. "mapped" only says that it is in memory. */
export interface CoverageClaim { offset: bigint; size: bigint; level: "decoded" | "section" | "mapped"; what: string }

interface Range { start: bigint; end: bigint; level: CoverageClaim["level"] | "none"; what: string }

const KINDS = { decoded: "decoded", section: "recognized", mapped: "recognized", none: "unknown" } as const;

/** The claims that say more win: decoded, then section, then mapped. */
export function computeCoverage(bytes: Uint8Array, claims: readonly CoverageClaim[]): Coverage {
  let ranges = layer(claims, "decoded");
  ranges = fillGaps(ranges, layer(claims, "section"));
  ranges = fillGaps(ranges, layer(claims, "mapped"));
  ranges = fillGaps(ranges, [{ start: 0n, end: BigInt(bytes.length), level: "none", what: "" }]);
  return ranges.map(({ start, end, level, what }) => {
    const range = { offset: fileOffset(start), size: end - start };
    const described = level === "decoded" || level === "section";
    return !described && isZero(bytes, start, end) ? { ...range, kind: "padding", what: "" } : { ...range, kind: KINDS[level], what };
  });
}

/** The claims of one level in order. When two overlap, the first keeps the bytes. */
function layer(claims: readonly CoverageClaim[], level: CoverageClaim["level"]): Range[] {
  const sorted = claims.filter((claim) => claim.level === level).sort((a, b) => Number(a.offset - b.offset));
  const ranges: Range[] = [];
  let covered = 0n;
  for (const { offset, size, what } of sorted) {
    const start = offset > covered ? offset : covered;
    const end = offset + size;
    if (end <= start) continue;
    ranges.push({ start, end, level, what });
    covered = end;
  }
  return ranges;
}

/** Keeps all of `over`, and adds the parts of `under` that it leaves free. Both are in order. */
function fillGaps(over: readonly Range[], under: readonly Range[]): Range[] {
  const result: Range[] = [];
  let next = 0;
  for (const range of under) {
    let start = range.start;
    while (next < over.length && over[next]!.start < range.end) {
      const upper = over[next]!;
      if (upper.start > start) result.push({ ...range, start, end: upper.start });
      if (upper.end > start) start = upper.end;
      if (upper.end > range.end) break;
      result.push(upper);
      next++;
    }
    if (start < range.end) result.push({ ...range, start });
  }
  return [...result, ...over.slice(next)].sort((a, b) => Number(a.start - b.start));
}

function isZero(bytes: Uint8Array, start: bigint, end: bigint): boolean {
  return bytes.subarray(Number(start), Number(end)).every((byte) => byte === 0);
}
