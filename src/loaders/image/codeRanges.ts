import type { Address } from "../../shared/index.ts";
import type { Image } from "./image.ts";

export interface CodeRange { start: Address; end: bigint }

/**
 * Where the file has instructions. The sections say it best, because memory that the program can
 * execute also has headers, and data from old linkers. Without sections, all of that memory counts.
 */
export function findCodeRanges({ sections, mappings }: Pick<Image, "sections" | "mappings">): CodeRange[] {
  const fromSections = sections.flatMap(({ address: start, size, hasCode }) => (hasCode && start !== null ? [{ start, end: start + size }] : []));
  if (fromSections.length > 0) return fromSections;
  return mappings.filter(({ permissions }) => permissions.execute).map(({ address: start, size }) => ({ start, end: start + size }));
}
