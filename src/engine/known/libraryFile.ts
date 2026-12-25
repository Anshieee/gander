import { packArrays, readFlatFile, unpackArrays, writeFlatFile } from "../storage/flatFile.ts";
import type { Library, Link, LinkKind, Part } from "./library.ts";

/** Change it when a file means something else, or when `makeLibrary` learns something else. Then the files have to be made again. */
export const LIBRARY_VERSION = 1;
export const LIBRARY_FILE = ".known";

type Info = Pick<Library, "name" | "version" | "architecture">;

const KINDS: readonly LinkKind[] = ["relative", "address", "pointer", "table", "other"];
const NO_TARGET = -1;
/** How many numbers each part, link and shape has. A shape is what many links have in common. */
const PART = 8, LINK = 4, SHAPE = 3;

export function writeLibrary(path: string, library: Library): Promise<void> {
  const { name, version, architecture, parts, outside } = library;
  const shapes = new Map<string, number>();
  const links = parts.flatMap(({ links }) => links.map((link, index) => {
    const shape = [KINDS.indexOf(link.kind), link.from, link.to].join();
    if (!shapes.has(shape)) shapes.set(shape, shapes.size);
    return [link.at - (links[index - 1]?.at ?? 0), shapes.get(shape)!, link.distance, link.target ?? NO_TARGET];
  }));
  const body = packArrays(LIBRARY_VERSION, {
    names: new TextEncoder().encode([...parts.map(({ names }) => names.join("\t")), ...outside].join("\n")),
    parts: columns(PART, parts.map(({ kind, section, offset, size, fixed, start, links, isCopied }) => [Number(kind === "data"), section, offset, size, fixed, start.size, links.length, Number(isCopied)])),
    hashes: Uint32Array.from(parts.flatMap(({ start, hash }) => [start.hash, hash])),
    links: columns(LINK, links),
    shapes: Int32Array.from([...shapes.keys()].flatMap((shape) => shape.split(",").map(Number))),
  });
  return body.arrayBuffer().then((bytes) => writeFlatFile(path, LIBRARY_VERSION, {
    info: new TextEncoder().encode(JSON.stringify({ name, version, architecture } satisfies Info)),
    body: Bun.zstdCompressSync(new Uint8Array(bytes), { level: 19 }),
  }));
}

/** null: it is not a library, or another version of gander wrote it. */
export function readLibrary(path: string): Library | null {
  const file = readFlatFile<"info" | "body">(path, LIBRARY_VERSION);
  return file && { ...JSON.parse(new TextDecoder().decode(file.info)) as Info, ...readBody(file.body) };
}

function readBody(compressed: Uint8Array<ArrayBuffer>): Pick<Library, "parts" | "outside"> {
  const body = unpackArrays<"names" | "parts" | "hashes" | "links" | "shapes">(new Uint8Array(Bun.zstdDecompressSync(compressed)), LIBRARY_VERSION)!;
  const numbers = (bytes: Uint8Array<ArrayBuffer>) => new Int32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  const [parts, links, shapes] = [numbers(body.parts), numbers(body.links), numbers(body.shapes)];
  const hashes = new Uint32Array(body.hashes.buffer, body.hashes.byteOffset, body.hashes.length / 4);
  const names = new TextDecoder().decode(body.names).split("\n");
  const count = parts.length / PART;
  const linkCount = links.length / LINK;
  let next = 0;
  const readLinks = (of: number): Link[] => {
    let at = 0;
    return Array.from({ length: of }, () => {
      const link = next++;
      const shape = links[linkCount + link]! * SHAPE;
      const target = links[3 * linkCount + link]!;
      at += links[link]!;
      return { at, kind: KINDS[shapes[shape]!]!, from: shapes[shape + 1]!, to: shapes[shape + 2]!, distance: links[2 * linkCount + link]!, target: target === NO_TARGET ? null : target };
    });
  };
  return {
    parts: Array.from({ length: count }, (_, part): Part => {
      const column = (number: number) => parts[number * count + part]!;
      return {
        kind: column(0) === 1 ? "data" : "code", names: names[part] === "" ? [] : names[part]!.split("\t"), isCopied: column(7) === 1, section: column(1), offset: column(2), size: column(3), fixed: column(4),
        start: { size: column(5), hash: hashes[part * 2]! }, hash: hashes[part * 2 + 1]!, links: readLinks(column(6)),
      };
    }),
    outside: names.slice(count),
  };
}

/** All the first numbers, then all the second ones: it compresses better. */
const columns = (width: number, rows: readonly (readonly number[])[]) => Int32Array.from({ length: width * rows.length }, (_, i) => rows[i % rows.length]![Math.floor(i / rows.length)]!);
