import { findSources } from "./sources.ts";

/** Writes which packages the next build would learn from: `bun tools/known-libraries/list.ts sources.json`. */
const sources = await findSources();
await Bun.write(process.argv[2]!, sources.map(({ files, ...source }) => JSON.stringify({ ...source, files: files.source })).join("\n"));
for (const [name, all] of Map.groupBy(sources, ({ name }) => name)) console.log(name, all.length);
console.log(sources.length);
