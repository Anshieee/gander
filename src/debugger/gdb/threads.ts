import type { Connection } from "./connection.ts";
import { readObject } from "./object.ts";

/** `id`: in the words of the target. */
export interface Thread { id: string; name: string }

export async function readThreads(connection: Connection): Promise<Thread[]> {
  const text = Buffer.from(await readObject(connection, "threads"), "latin1").toString();
  if (text === "") return askThreads(connection);
  return [...text.matchAll(/<thread\s[^>]*>/g)].map(([tag]) => ({ id: /\sid="([^"]*)"/.exec(tag)?.[1] ?? "", name: unescape(/\sname="([^"]*)"/.exec(tag)?.[1] ?? "") }));
}

/** QEMU says it of each thread of a program, also of those that wait. */
const OF_QEMU = /^CPU#\d+ \[running\]$/;

/** The older way, for a target that does not have the list as a file. */
async function askThreads(connection: Connection): Promise<Thread[]> {
  const ids: string[] = [];
  for (let answer = await connection.ask("qfThreadInfo"); answer.startsWith("m"); answer = await connection.ask("qsThreadInfo")) ids.push(...answer.slice(1).split(","));
  return Promise.all(ids.map(async (id) => ({ id, name: Buffer.from(await connection.ask(`qThreadExtraInfo,${id}`), "hex").toString().replace(OF_QEMU, "") })));
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The text of an attribute of XML. */
export const unescape = (text: string) => text.replace(/&(\w+);/g, (all, entity) => ENTITIES[entity] ?? all);

/** The number of a thread for the system. The target says it as "p6a1.6a3" or "6a3". */
export const numberOf = (thread: string) => Number.parseInt(thread.slice(thread.indexOf(".") + 1), 16);
