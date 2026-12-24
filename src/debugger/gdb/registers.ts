import type { Connection } from "./connection.ts";
import { readObject } from "./object.ts";

/** A register, with its place in the bytes of all of them. */
export interface RegisterPlace { name: string; number: number; offset: number; size: number }

/** Asks which registers there are. */
export async function readRegisterPlaces(connection: Connection): Promise<RegisterPlace[]> {
  const places: RegisterPlace[] = [];
  let [number, offset] = [0, 0];
  for (const [tag] of (await readDescription(connection, "target.xml")).matchAll(/<reg\s[^>]*>/g)) {
    const attribute = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
    number = Number(attribute("regnum") ?? number);
    const size = Number(attribute("bitsize")) / 8;
    places.push({ name: attribute("name")!, number, offset, size });
    number++;
    offset += size;
  }
  return places;
}

/** The XML of the registers, with the other files that it includes. */
async function readDescription(connection: Connection, file: string): Promise<string> {
  const text = (await readObject(connection, "features", file)).replace(/<!--.*?-->/gs, ""); // QEMU has registers in comments
  const pieces = text.split(/<xi:include\s+href="([^"]*)"\s*\/>/);
  const read = await Promise.all(pieces.map((piece, i) => (i % 2 === 0 ? piece : readDescription(connection, piece))));
  return read.join("");
}
