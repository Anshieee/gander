import type { SourceLine } from "../../loaders/index.ts";

export const describeLine = (line: SourceLine | null) => (line ? `${line.file}:${line.line}` : null);
