import type { Constants } from "./readConstants.ts";

interface Section { name: string; type: number; flags: bigint; address: bigint; offset: number; size: number; link: number; info: number; entrySize: number }

/**
 * What an x86-64 file uses of the ELF format, such as `DT_RELR` or `shape: no section headers`.
 * It does not use the loader of gander, so it also finds what the loader misses. null: not a file for gander.
 */
export function findElfFeatures(bytes: Uint8Array, constants: Constants): Set<string> | null {
  if (bytes.length < 64 || Buffer.from(bytes.subarray(0, 6)).toString("latin1") !== "\x7fELF\x02\x01") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const u64 = (at: number) => view.getBigUint64(at, true);
  if (u16(18) !== 62) return null;
  const found = new Set<string>();
  const shape = (what: string) => void found.add(`shape: ${what}`);
  const value = (family: string, number: number | bigint) => void found.add(constants[family]?.[number.toString()] ?? `${family}_? 0x${number.toString(16)}`);
  const bits = (family: string, number: bigint) => {
    for (let bit = 0n; bit < 64n; bit++) if (number & (1n << bit)) value(family, 1n << bit);
  };
  const text = (at: number) => {
    const end = bytes.indexOf(0, at);
    return Buffer.from(bytes.subarray(at, end === -1 ? undefined : Math.min(end, at + 200))).toString("latin1");
  };
  const fits = (offset: number, size: number) => offset + size <= bytes.length;

  value("ET", u16(16));
  value("ELFOSABI", bytes[7]!);
  if (bytes[8] !== 0) shape("ABI version is not 0");
  if (u64(24) === 0n) shape("no entry");

  const sectionsAt = Number(u64(40));
  let sectionCount = u16(60);
  let nameTable = u16(62);
  const headers = sectionsAt > 0 && fits(sectionsAt, 64);
  if (headers && sectionCount === 0) { shape("more than 65279 sections"); sectionCount = Number(u64(sectionsAt + 32)); }
  if (headers && nameTable === 0xffff) nameTable = u32(sectionsAt + 40);
  if (sectionsAt === 0 || sectionCount === 0) shape("no section headers");
  else if (!fits(sectionsAt, sectionCount * 64)) shape("section headers outside the file");

  const segments = Array.from({ length: u16(56) }, (_, i) => Number(u64(32)) + i * 56).filter((at) => fits(at, 56))
    .map((at) => ({ type: u32(at), flags: u32(at + 4), offset: Number(u64(at + 8)), address: u64(at + 16), size: Number(u64(at + 32)), memory: Number(u64(at + 40)) }));
  for (const { type } of segments) value("PT", type);
  const loads = segments.filter(({ type }) => type === 1);
  if (loads.some(({ flags }) => (flags & 3) === 3)) shape("a segment to write and execute");
  if (loads.some(({ flags }) => flags === 1)) shape("code that cannot be read");
  if (loads.some(({ size, memory }) => size === 0 && memory > 0)) shape("a segment without bytes in the file");
  if (loads.some((a, i) => loads.some((b, j) => i < j && a.offset < b.offset + b.size && b.offset < a.offset + a.size))) shape("segments share bytes of the file");
  if (loads.some(({ offset, size }) => !fits(offset, size))) shape("segments outside the file");
  if (loads.some(({ address }, i) => i > 0 && address < loads[i - 1]!.address)) shape("segments out of order");
  if (u16(16) === 3 && !segments.some(({ type }) => type === 3) && u64(24) !== 0n) shape("shared without an interpreter, with an entry");
  if (u16(16) === 2 && !segments.some(({ type }) => type === 2)) shape("static at a fixed address");

  const raw = Array.from({ length: Math.min(sectionCount, 1e6) }, (_, i) => sectionsAt + i * 64).filter((at) => sectionsAt > 0 && fits(at, 64));
  const names = raw[nameTable] === undefined ? null : Number(u64(raw[nameTable]! + 24));
  const sections: Section[] = raw.map((at) => ({
    name: names === null ? "" : text(names + u32(at)), type: u32(at + 4), flags: u64(at + 8), address: u64(at + 16),
    offset: Number(u64(at + 24)), size: Number(u64(at + 32)), link: u32(at + 40), info: u32(at + 44), entrySize: Number(u64(at + 56)),
  }));
  const isInFile = (section: Section) => section.type !== 8 && fits(section.offset, section.size);
  for (const section of sections) {
    value("SHT", section.type);
    bits("SHF", section.flags);
    if (section.name.startsWith(".zdebug_")) shape("old compression of debug sections");
    if (!isInFile(section)) continue;
    if (section.flags & 0x800n) value("ELFCOMPRESS", u32(section.offset));
    if (section.type === 2 || section.type === 11) for (let at = section.offset; at + 24 <= section.offset + section.size; at += 24) {
      value("STT", bytes[at + 4]! & 15);
      value("STB", bytes[at + 4]! >> 4);
      value("STV", bytes[at + 5]! & 3);
      if (u16(at + 6) === 0 || u16(at + 6) >= 0xff00) value("SHN", u16(at + 6));
    }
    const size = section.type === 4 ? 24 : section.type === 9 ? 16 : 0;
    if (size) for (let at = section.offset; at + size <= section.offset + section.size; at += size) found.add(`${constants.R_X86_64?.[u32(at + 8)] ?? `R_X86_64_? ${u32(at + 8)}`}${section.flags & 2n ? "" : " kept by the linker"}`);
    if (section.name === ".comment") for (const [, compiler] of Buffer.from(bytes.subarray(section.offset, section.offset + Math.min(section.size, 4096))).toString("latin1").matchAll(/(GCC: \([^)]*\) \d+(?:\.\d+)?|clang version \d+|rustc version \d\.\d+|Linker: \w+ \d+|mold \d+)/g)) found.add(`compiler: ${compiler!.replace(/\([^)]*\) /, "")}`);
  }
  const has = (name: string) => sections.some((section) => section.name === name);
  if (has(".eh_frame") && !segments.some(({ type }) => type === 0x6474e550)) shape(".eh_frame without its index");
  if (has(".gnu_debugdata")) shape("small symbol table in .gnu_debugdata");
  if (has(".gnu_debuglink")) shape("debug information in another file");
  if (has(".gnu_debugaltlink")) shape("debug information shared by files (dwz)");
  if (has(".gopclntab")) shape("Go");
  if (has(".ctors")) shape("constructors in .ctors");
  if (sections.some(({ name, type }) => name === ".text" && type === 8)) shape("only debug information");

  const notes = [...segments.filter(({ type }) => type === 4), ...sections.filter((section) => section.type === 7 && isInFile(section))];
  for (const { offset, size } of notes) for (let at = offset; at + 12 <= Math.min(offset + size, bytes.length);) {
    const nameSize = u32(at), contentSize = u32(at + 4), type = u32(at + 8);
    if (nameSize > 64 || !fits(at + 12, nameSize + contentSize)) break;
    const owner = text(at + 12).slice(0, nameSize);
    found.add(`note: ${owner} ${type}`);
    if (owner === "CORE" || owner === "LINUX") value("NT", type);
    const content = at + 12 + ((nameSize + 3) & ~3);
    if (owner === "GNU" && type === 5) for (let p = content; p + 8 <= content + contentSize; p += 8 + ((u32(p + 4) + 7) & ~7)) value("GNU_PROPERTY", u32(p));
    at = content + ((contentSize + 3) & ~3);
  }

  const dynamic = segments.find(({ type }) => type === 2);
  const tags = new Map<string, bigint>();
  if (dynamic && fits(dynamic.offset, dynamic.size)) for (let at = dynamic.offset; at + 16 <= dynamic.offset + dynamic.size; at += 16) {
    const tag = u64(at);
    value("DT", tag);
    if (tag === 0n) break;
    if (tag === 30n) bits("DF", u64(at + 8));
    if (tag === 0x6ffffffbn) bits("DF_1", u64(at + 8));
    tags.set(tag.toString(), u64(at + 8));
  }
  if (tags.size > 0) shape(`hash of symbols: ${tags.has("4") ? "old " : ""}${tags.has(String(0x6ffffef5)) ? "gnu" : ""}`.trim());

  const index = segments.find(({ type }) => type === 0x6474e550);
  if (index && fits(index.offset, 4)) shape(`encoding of .eh_frame_hdr is ${Buffer.from(bytes.subarray(index.offset, index.offset + 4)).toString("hex")}`);
  return found;
}
