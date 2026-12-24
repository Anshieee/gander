// PROTOTYPE. Reads only what the spike needs from a thin ARM64 Mach-O file.

export interface Program {
  code: Uint32Array;
  codeStart: number;
  entry: number;
  starts: number[]; // function starts inside __text, sorted
  ends: Map<number, number>;
  imports: Map<number, string>; // stub address -> name
}

export async function loadProgram(path: string): Promise<Program> {
  const bytes = await Bun.file(path).arrayBuffer();
  const view = new DataView(bytes);
  const u32 = (at: number) => view.getUint32(at, true);
  const u64 = (at: number) => Number(view.getBigUint64(at, true));
  const text = (at: number, max: number) => {
    const raw = new Uint8Array(bytes, at, Math.min(max, bytes.byteLength - at));
    const end = raw.indexOf(0);
    return new TextDecoder().decode(end < 0 ? raw : raw.subarray(0, end));
  };
  if (u32(0) !== 0xfeedfacf || (u32(4) !== 0x0100000c && u32(4) !== 0x01000007)) throw new Error("expected a thin ARM64 or x86-64 Mach-O file");

  let base = 0, entryOffset = -1, startsAt = 0, startsSize = 0, symbols = 0, strings = 0, indirect = 0;
  let code: { address: number; size: number; offset: number } | null = null;
  let stubs: { address: number; size: number; first: number; each: number } | null = null;
  for (let i = 0, at = 32; i < u32(16); i++, at += u32(at + 4)) {
    const command = u32(at);
    if (command === 0x19) {
      if (text(at + 8, 16) === "__TEXT") base = u64(at + 24);
      for (let s = 0, sec = at + 72; s < u32(at + 64); s++, sec += 80) {
        const name = text(sec, 16);
        if (name === "__text") code = { address: u64(sec + 32), size: u64(sec + 40), offset: u32(sec + 48) };
        if (name === "__stubs") stubs = { address: u64(sec + 32), size: u64(sec + 40), first: u32(sec + 68), each: u32(sec + 72) };
      }
    } else if (command === 0x2) { symbols = u32(at + 8); strings = u32(at + 16); }
    else if (command === 0xb) indirect = u32(at + 56);
    else if (command === 0x26) { startsAt = u32(at + 8); startsSize = u32(at + 12); }
    else if (command === 0x80000028) entryOffset = u64(at + 8);
  }
  if (!code) throw new Error("no __text section");

  const starts: number[] = [];
  const codeEnd = code.address + code.size;
  for (let at = startsAt, address = base; at < startsAt + startsSize;) {
    let delta = 0, shift = 1, byte: number;
    do { byte = view.getUint8(at++); delta += (byte & 0x7f) * shift; shift *= 128; } while (byte & 0x80);
    if (delta === 0) break;
    address += delta;
    if (address >= code.address && address < codeEnd) starts.push(address);
  }
  const ends = new Map(starts.map((start, i) => [start, starts[i + 1] ?? codeEnd]));

  const imports = new Map<number, string>();
  if (stubs) for (let i = 0; i < stubs.size / stubs.each; i++) {
    const symbol = u32(indirect + 4 * (stubs.first + i));
    if (symbol & 0xc0000000) continue; // local or absolute, has no name here
    imports.set(stubs.address + i * stubs.each, text(strings + u32(symbols + 16 * symbol), 512));
  }
  return { code: new Uint32Array(bytes.slice(code.offset, code.offset + (code.size & ~3))), codeStart: code.address, entry: base + entryOffset, starts, ends, imports };
}
