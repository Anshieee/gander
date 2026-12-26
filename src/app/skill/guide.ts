import { basename, join } from "node:path";

const read = (file: string) => Bun.file(join(import.meta.dir, file)).text();

/** The guide has what most work needs. Each topic has one more page, because an agent pays for all that it reads. */
export const readGuide = (): Promise<string> => read("guide.md");

export const TOPICS: readonly string[] = [...new Bun.Glob("*.md").scanSync(join(import.meta.dir, "topics"))].map((file) => basename(file, ".md")).sort();

export const readTopic = (topic: string): Promise<string> => read(`topics/${topic}.md`);

/** The commands in the text of a page. */
const examplesOf = (page: string): string[] => [...page.matchAll(/^```sh\n(.*?)^```/gms)].flatMap(([, block]) => block!.split("\n")).filter((line) => line.startsWith("gander "));

/** All the examples that start with some words, and the topics that have them. An example is only in one place. */
export async function readExamples(start = "gander "): Promise<{ examples: string[]; topics: string[] }> {
  const pages = await Promise.all([readGuide(), ...TOPICS.map(readTopic)]);
  const found = pages.map((page) => examplesOf(page).filter((example) => example.startsWith(start)));
  return { examples: found.flat(), topics: TOPICS.filter((_, i) => found[i + 1]!.length > 0) };
}
