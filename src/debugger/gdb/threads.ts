import type { Connection } from "./connection.ts";
import { readObject } from "./object.ts";

/** `id`: in the words of the target. */
export interface Thread { id: string; name: string }

export async function readThreads(connection: Connection): Promise<Thread[]> {
  const text = Buffer.from(await readObject(connection, "threads"), "latin1").toString();
  return [...text.matchAll(/<thread\s[^>]*>/g)].map(([tag]) => ({ id: /\sid="([^"]*)"/.exec(tag)?.[1] ?? "", name: unescape(/\sname="([^"]*)"/.exec(tag)?.[1] ?? "") }));
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The text of an attribute of XML. */
export const unescape = (text: string) => text.replace(/&(\w+);/g, (all, entity) => ENTITIES[entity] ?? all);
