import type { Connection } from "./connection.ts";

const PART_SIZE = 0x10000; // each part takes a trip through the network

/** Reads something that the target gives in parts, with one letter for each byte. It is empty when the target does not have it. */
export async function readObject(connection: Connection, kind: string, name = ""): Promise<string> {
  let text = "";
  for (;;) {
    const part = await connection.ask(`qXfer:${kind}:read:${name}:${text.length.toString(16)},${PART_SIZE.toString(16)}`);
    if (!part.startsWith("m")) return text + (part.startsWith("l") ? part.slice(1) : "");
    text += part.slice(1);
  }
}
