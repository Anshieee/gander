/** One file of an archive such as `libc.a`. */
export interface ArchiveMember { name: string; bytes: Uint8Array }

const MAGIC = "!<arch>\n";
const HEADER_SIZE = 60;
const text = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);

export const isArchive = (bytes: Uint8Array) => text(bytes.subarray(0, MAGIC.length)) === MAGIC;

/** The files in an archive, without the index of its symbols. It stops at the first header that is damaged. */
export function* readArchive(bytes: Uint8Array): Generator<ArchiveMember, void> {
  let longNames: Uint8Array = new Uint8Array();
  for (let at = MAGIC.length; at + HEADER_SIZE <= bytes.length;) {
    const header = text(bytes.subarray(at, at + HEADER_SIZE));
    const size = Number(header.slice(48, 58));
    if (!header.endsWith("`\n") || !Number.isInteger(size) || size < 0) return;
    const content = bytes.subarray(at + HEADER_SIZE, at + HEADER_SIZE + size);
    at += HEADER_SIZE + size + (size % 2); // each one starts at an even place
    const name = header.slice(0, 16).trimEnd();
    if (name === "//") longNames = content;
    else if (name === "/" || name === "/SYM64/" || name.startsWith("__.SYMDEF")) continue;
    else if (/^\/\d+$/.test(name)) yield { name: longNameAt(longNames, Number(name.slice(1))), bytes: content };
    else if (name.startsWith("#1/")) {
      // BSD writes a long name before the content.
      const length = Number(name.slice(3));
      yield { name: text(content.subarray(0, length)).replace(/\0+$/, ""), bytes: content.subarray(length) };
    } else yield { name: name.replace(/\/$/, ""), bytes: content };
  }
}

function longNameAt(names: Uint8Array, start: number): string {
  const end = names.indexOf(0x0a, start);
  return text(names.subarray(start, end === -1 ? undefined : end)).replace(/\/$/, "");
}
